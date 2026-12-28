"use strict";

const { sleep } = require("../../utils/time");
const {
  fetchSheetCsv,
  findColumnIndex,
  normalizeHeader,
  parseCsv,
  parseSheetFlag
} = require("./sheetApplications");

const MC_USERNAME_RE = /^[a-zA-Z0-9_]{1,16}$/;
const SNOWFLAKE = /^\d{15,25}$/;
const MOJANG_BULK_URL = "https://api.mojang.com/profiles/minecraft";
const MOJANG_SINGLE_URL = "https://api.mojang.com/users/profiles/minecraft";
const MOJANG_BATCH_SIZE = 10;
const MOJANG_TIMEOUT_MS = 15000;

const formatDashedUuid = (rawId) => {
  const clean = String(rawId || "")
    .replace(/-/g, "")
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) return null;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
};

const extractDiscordIdValue = (raw) => {
  const trimmed = String(raw || "").trim();
  return SNOWFLAKE.test(trimmed) ? trimmed : null;
};

const extractSheetMinecraftUsernames = (csvText, includeMode = "accepted") => {
  const rows = parseCsv(csvText);
  if (!rows.length) {
    throw new Error("The Google Sheet appears to be empty.");
  }

  const headers = rows[0].map(normalizeHeader);
  const mcIndex = findColumnIndex(
    headers,
    (header) =>
      header.includes("minecraft username") ||
      header.includes("mc username") ||
      header.includes("minecraft name") ||
      header === "minecraft" ||
      header === "ign"
  );
  const discordIdIndex = findColumnIndex(
    headers,
    (header) =>
      header.includes("discord id") ||
      header === "user id" ||
      header === "userid" ||
      header === "id"
  );
  const discordUserIndex = findColumnIndex(
    headers,
    (header) => header.includes("discord username") || header === "discord"
  );
  const acceptedIndex = findColumnIndex(
    headers,
    (header) => header === "accepted" || header.startsWith("accepted ")
  );
  const deniedIndex = findColumnIndex(
    headers,
    (header) => header === "denied" || header.startsWith("denied ")
  );

  if (mcIndex === -1) {
    throw new Error(
      "Could not find a Minecraft Username column (expected a header like 'Minecraft Username')."
    );
  }

  if (includeMode !== "all" && acceptedIndex === -1 && deniedIndex === -1) {
    throw new Error("Could not find an 'Accepted' or 'Denied' column in the sheet.");
  }

  const byLowerName = new Map();
  let totalRows = 0;
  let blankMc = 0;

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const cells = rows[rowIndex];
    totalRows += 1;

    const mcName = String(cells[mcIndex] || "").trim();
    if (!mcName) {
      blankMc += 1;
      continue;
    }

    const discordId =
      discordIdIndex !== -1 ? extractDiscordIdValue(cells[discordIdIndex]) : null;
    const discordUsername =
      discordUserIndex !== -1 ? String(cells[discordUserIndex] || "").trim() : "";
    const accepted = acceptedIndex !== -1 ? parseSheetFlag(cells[acceptedIndex]) : false;
    const denied = deniedIndex !== -1 ? parseSheetFlag(cells[deniedIndex]) : false;
    const lower = mcName.toLowerCase();

    if (!byLowerName.has(lower)) {
      byLowerName.set(lower, {
        name: mcName,
        discordId: null,
        discordUsername: "",
        acceptedDiscordId: null,
        acceptedDiscordUsername: "",
        hasAccepted: false,
        hasDeniedOnly: false,
        hasOther: false
      });
    }

    const record = byLowerName.get(lower);
    if (discordId) record.discordId = discordId;
    if (discordUsername) record.discordUsername = discordUsername;

    if (accepted && !denied) {
      record.hasAccepted = true;
      if (discordId) record.acceptedDiscordId = discordId;
      if (discordUsername) record.acceptedDiscordUsername = discordUsername;
    } else if (denied && !accepted) {
      record.hasDeniedOnly = true;
    } else {
      record.hasOther = true;
    }
  }

  const items = [];
  for (const record of byLowerName.values()) {
    const include =
      includeMode === "accepted"
        ? record.hasAccepted
        : includeMode === "not_denied"
          ? record.hasAccepted || record.hasOther
          : true;

    if (!include) continue;

    items.push({
      name: record.name,
      discordId: record.acceptedDiscordId || record.discordId || null,
      discordUsername: record.acceptedDiscordUsername || record.discordUsername || ""
    });
  }

  return {
    items,
    usernames: items.map((item) => item.name),
    totalRows,
    blankMc
  };
};

const parseExtraUsernames = (rawExtra) => {
  if (!rawExtra) return [];
  return String(rawExtra)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
};

const fetchMojangJson = async (url, options, maxAttempts = 3) => {
  let lastError = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(MOJANG_TIMEOUT_MS)
      });
      if (response.status === 429 || (response.status >= 500 && response.status <= 599)) {
        if (attempt < maxAttempts - 1) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts - 1) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
    }
  }
  throw lastError || new Error("Mojang API request failed.");
};

const lookupSingleMojangProfile = async (username) => {
  const response = await fetchMojangJson(
    `${MOJANG_SINGLE_URL}/${encodeURIComponent(username)}`,
    { method: "GET" }
  );
  if (response.status === 204 || response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Mojang API returned HTTP ${response.status} for ${username}.`);
  }
  const data = await response.json();
  const uuid = formatDashedUuid(data && data.id);
  if (!uuid || !data.name) return null;
  return { uuid, name: data.name };
};

const normalizeCandidateItem = (raw) => {
  if (raw && typeof raw === "object") {
    return {
      name: String(raw.name || "").trim(),
      discordId: raw.discordId || null,
      discordUsername: String(raw.discordUsername || "").trim()
    };
  }
  return {
    name: String(raw || "").trim(),
    discordId: null,
    discordUsername: ""
  };
};

const resolveMojangProfiles = async (rawItems) => {
  const invalidMap = new Map();
  const validMap = new Map();

  for (const raw of rawItems) {
    const item = normalizeCandidateItem(raw);
    if (!item.name) continue;
    const lower = item.name.toLowerCase();

    if (!MC_USERNAME_RE.test(item.name)) {
      const existingInvalid = invalidMap.get(lower);
      if (!existingInvalid) {
        invalidMap.set(lower, item);
      } else {
        if (!existingInvalid.discordId && item.discordId) existingInvalid.discordId = item.discordId;
        if (!existingInvalid.discordUsername && item.discordUsername) {
          existingInvalid.discordUsername = item.discordUsername;
        }
      }
      continue;
    }

    const existingValid = validMap.get(lower);
    if (!existingValid) {
      validMap.set(lower, item);
    } else {
      if (!existingValid.discordId && item.discordId) existingValid.discordId = item.discordId;
      if (!existingValid.discordUsername && item.discordUsername) {
        existingValid.discordUsername = item.discordUsername;
      }
    }
  }

  const uniqueItems = [...validMap.values()];
  const resolvedMap = new Map();
  const notFound = [];

  for (let start = 0; start < uniqueItems.length; start += MOJANG_BATCH_SIZE) {
    const batch = uniqueItems.slice(start, start + MOJANG_BATCH_SIZE);
    const batchNames = batch.map((entry) => entry.name);
    const response = await fetchMojangJson(MOJANG_BULK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(batchNames)
    });

    if (response.ok) {
      const profiles = await response.json().catch(() => []);
      if (Array.isArray(profiles)) {
        for (const profile of profiles) {
          const uuid = formatDashedUuid(profile && profile.id);
          if (uuid && profile.name) {
            resolvedMap.set(profile.name.toLowerCase(), { uuid, name: profile.name });
          }
        }
      }
      for (const candidate of batch) {
        if (!resolvedMap.has(candidate.name.toLowerCase())) {
          notFound.push(candidate);
        }
      }
      continue;
    }

    for (const candidate of batch) {
      const profile = await lookupSingleMojangProfile(candidate.name);
      if (profile) {
        resolvedMap.set(profile.name.toLowerCase(), profile);
      } else {
        notFound.push(candidate);
      }
    }
  }

  const entries = [];
  for (const item of uniqueItems) {
    const entry = resolvedMap.get(item.name.toLowerCase());
    if (entry) entries.push(entry);
  }

  return {
    entries,
    invalid: [...invalidMap.values()],
    notFound
  };
};

const createWhitelistFromSheet = async ({ sheetInput, includeMode = "accepted", extraRaw = "" }) => {
  const { csvText } = await fetchSheetCsv(sheetInput);
  const sheetResult = extractSheetMinecraftUsernames(csvText, includeMode);
  const extraItems = parseExtraUsernames(extraRaw).map((name) => ({
    name,
    discordId: null,
    discordUsername: ""
  }));
  const combined = [...sheetResult.items, ...extraItems];
  const resolved = await resolveMojangProfiles(combined);

  return {
    ...resolved,
    sheetTotalRows: sheetResult.totalRows,
    sheetUsernamesCount: sheetResult.items.length,
    extraUsernamesCount: extraItems.length,
    blankMc: sheetResult.blankMc,
    jsonText: JSON.stringify(resolved.entries, null, 2)
  };
};

module.exports = {
  formatDashedUuid,
  extractSheetMinecraftUsernames,
  parseExtraUsernames,
  resolveMojangProfiles,
  createWhitelistFromSheet
};
