"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder
} = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const { getClient } = require("../../client/instance");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const { sendActionLog } = require("../../services/actionLog");
const { botState, getGuildBucket, saveBotState } = require("../../services/storage");
const { fetchUserSafe } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");
const { createRuntimeId, truncateForEmbed } = require("../../utils/text");
const { formatDurationShort, sleep } = require("../../utils/time");
const { sendDmWithRetry } = require("../dmbot/dmbot");

const SNOWFLAKE = /^\d{15,25}$/;
const SHEET_ID_ONLY = /^[a-zA-Z0-9_-]{20,}$/;
const JOB_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const SHEET_PROCESS_DELAY_MS = 1000;
const LIST_PAGE_SIZE = 25;
const TRUTHY_FLAGS = new Set(["true", "yes", "1", "checked", "x"]);
const FALSY_FLAGS = new Set(["", "false", "no", "0", "unchecked"]);

const pendingSheetAppJobs = new Map();

const parseSheetRef = (rawInput) => {
  const raw = String(rawInput || "").trim();
  if (!raw) {
    throw new Error("No Google Sheet link or ID was provided.");
  }

  if (SHEET_ID_ONLY.test(raw)) {
    return {
      csvUrl: `https://docs.google.com/spreadsheets/d/${raw}/export?format=csv`,
      sheetKey: raw
    };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid Google Sheet link or ID. Paste a Google Sheets URL or spreadsheet ID.");
  }

  if (
    (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    parsed.hostname.toLowerCase() !== "docs.google.com"
  ) {
    throw new Error("Only Google Sheets links (docs.google.com) or spreadsheet IDs are supported.");
  }

  if (parsed.pathname.includes("/spreadsheets/d/e/")) {
    if (!parsed.pathname.endsWith("/pub") && parsed.searchParams.get("output") !== "csv") {
      throw new Error(
        "Published Google Sheet links must end with /pub?output=csv (or pass the normal sheet link)."
      );
    }
    parsed.searchParams.set("output", "csv");
    const pubMatch = parsed.pathname.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)/);
    return {
      csvUrl: parsed.toString(),
      sheetKey: pubMatch ? `pub:${pubMatch[1]}` : parsed.toString()
    };
  }

  const match = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) {
    throw new Error("Could not find a spreadsheet ID in that Google Sheets link.");
  }

  const sheetId = match[1];
  const gidFromQuery = parsed.searchParams.get("gid");
  const gidFromHash = parsed.hash ? parsed.hash.match(/gid=(\d+)/)?.[1] : null;
  const gid = gidFromQuery || gidFromHash;
  const validGid = gid && /^\d+$/.test(gid) ? gid : null;

  return {
    csvUrl: validGid
      ? `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${validGid}`
      : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`,
    sheetKey: validGid && validGid !== "0" ? `${sheetId}:${validGid}` : sheetId
  };
};

const buildSheetCsvUrl = (rawInput) => parseSheetRef(rawInput).csvUrl;

const parseCsv = (rawText) => {
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];

    if (inQuotes) {
      if (ch === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((entry) => entry.some((cell) => String(cell || "").trim() !== ""));
};

const normalizeHeader = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const findColumnIndex = (headers, predicate) => headers.findIndex((header) => predicate(header));

const extractDiscordId = (raw) => {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { userId: null, isBlank: true, reason: "Blank Discord ID" };
  }
  if (!SNOWFLAKE.test(trimmed)) {
    return {
      userId: null,
      isBlank: false,
      reason: `Invalid Discord ID (${truncateForEmbed(trimmed, 40)} — must be numbers only)`
    };
  }
  return { userId: trimmed, isBlank: false, reason: null };
};

const parseSheetFlag = (raw) => {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase();
  if (TRUTHY_FLAGS.has(normalized)) return true;
  if (FALSY_FLAGS.has(normalized)) return false;
  return false;
};

const formatDisplayUsername = (discordUsername, minecraftUsername) => {
  if (discordUsername && minecraftUsername) {
    return `${discordUsername} (MC: ${minecraftUsername})`;
  }
  return discordUsername || (minecraftUsername ? `MC: ${minecraftUsername}` : "Unknown user");
};

const getRowDecision = (accepted, denied) => {
  if (accepted && denied) return { status: "conflict", label: "Conflict" };
  if (accepted) return { status: "accepted", label: "Accepted" };
  if (denied) return { status: "denied", label: "Denied" };
  return { status: "pending", label: "Pending" };
};

const pickLatestField = (rows, field) => {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (rows[index][field]) return rows[index][field];
  }
  return "";
};

const parseSheetApplications = (csvText) => {
  const rows = parseCsv(csvText);
  if (!rows.length) {
    throw new Error("The Google Sheet appears to be empty.");
  }

  const headers = rows[0].map(normalizeHeader);
  const discordIdIndex = findColumnIndex(
    headers,
    (header) =>
      header.includes("discord id") ||
      header === "user id" ||
      header === "userid" ||
      header === "id"
  );
  const acceptedIndex = findColumnIndex(
    headers,
    (header) => header === "accepted" || header.startsWith("accepted ")
  );
  const deniedIndex = findColumnIndex(
    headers,
    (header) => header === "denied" || header.startsWith("denied ")
  );
  const discordUserIndex = findColumnIndex(
    headers,
    (header) => header.includes("discord username") || header === "discord"
  );
  const minecraftUserIndex = findColumnIndex(
    headers,
    (header) => header.includes("minecraft username") || header === "minecraft"
  );

  if (discordIdIndex === -1) {
    throw new Error("Could not find a Discord ID column (expected a header like 'Discord Id').");
  }
  if (acceptedIndex === -1 && deniedIndex === -1) {
    throw new Error("Could not find an 'Accepted' or 'Denied' column in the sheet.");
  }

  const groupedByUserId = new Map();
  const manualReview = [];
  let totalRows = 0;
  let blankId = 0;
  let invalidId = 0;
  let conflicting = 0;
  let pending = 0;
  let duplicates = 0;

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const cells = rows[rowIndex];
    totalRows += 1;

    const accepted = acceptedIndex !== -1 ? parseSheetFlag(cells[acceptedIndex]) : false;
    const denied = deniedIndex !== -1 ? parseSheetFlag(cells[deniedIndex]) : false;
    const discordUsername =
      discordUserIndex !== -1 ? String(cells[discordUserIndex] || "").trim() : "";
    const minecraftUsername =
      minecraftUserIndex !== -1 ? String(cells[minecraftUserIndex] || "").trim() : "";
    const decision = getRowDecision(accepted, denied);

    const parsedId = extractDiscordId(cells[discordIdIndex]);
    if (!parsedId.userId) {
      if (parsedId.isBlank) blankId += 1;
      else invalidId += 1;

      manualReview.push({
        rowNumber: rowIndex + 1,
        username: formatDisplayUsername(discordUsername, minecraftUsername),
        discordUsername,
        minecraftUsername,
        status: decision.status,
        decisionLabel: decision.label,
        reason: parsedId.reason
      });
      continue;
    }

    const userId = parsedId.userId;
    if (!groupedByUserId.has(userId)) {
      groupedByUserId.set(userId, []);
    }
    groupedByUserId.get(userId).push({
      rowNumber: rowIndex + 1,
      accepted,
      denied,
      discordUsername,
      minecraftUsername
    });
  }

  const entries = [];
  for (const [userId, userRows] of groupedByUserId) {
    if (userRows.length > 1) {
      duplicates += userRows.length - 1;
    }

    const acceptedRows = userRows.filter((row) => row.accepted && !row.denied);
    const conflictRows = userRows.filter((row) => row.accepted && row.denied);
    const deniedRows = userRows.filter((row) => row.denied && !row.accepted);

    if (acceptedRows.length) {
      entries.push({
        userId,
        rowNumber: acceptedRows[acceptedRows.length - 1].rowNumber,
        status: "accepted",
        discordUsername:
          pickLatestField(acceptedRows, "discordUsername") ||
          pickLatestField(userRows, "discordUsername"),
        minecraftUsername:
          pickLatestField(acceptedRows, "minecraftUsername") ||
          pickLatestField(userRows, "minecraftUsername")
      });
      continue;
    }

    if (conflictRows.length) {
      conflicting += 1;
      const latestConflict = conflictRows[conflictRows.length - 1];
      manualReview.push({
        rowNumber: latestConflict.rowNumber,
        userId,
        username: formatDisplayUsername(
          pickLatestField(conflictRows, "discordUsername") ||
            pickLatestField(userRows, "discordUsername"),
          pickLatestField(conflictRows, "minecraftUsername") ||
            pickLatestField(userRows, "minecraftUsername")
        ),
        discordUsername:
          pickLatestField(conflictRows, "discordUsername") ||
          pickLatestField(userRows, "discordUsername"),
        minecraftUsername:
          pickLatestField(conflictRows, "minecraftUsername") ||
          pickLatestField(userRows, "minecraftUsername"),
        status: "conflict",
        decisionLabel: "Conflict",
        reason: "Both Accepted and Denied are checked"
      });
      continue;
    }

    if (deniedRows.length) {
      entries.push({
        userId,
        rowNumber: deniedRows[deniedRows.length - 1].rowNumber,
        status: "denied",
        discordUsername:
          pickLatestField(deniedRows, "discordUsername") ||
          pickLatestField(userRows, "discordUsername"),
        minecraftUsername:
          pickLatestField(deniedRows, "minecraftUsername") ||
          pickLatestField(userRows, "minecraftUsername")
      });
      continue;
    }

    pending += 1;
  }

  const acceptedCount = entries.filter((entry) => entry.status === "accepted").length;
  const deniedCount = entries.filter((entry) => entry.status === "denied").length;

  return {
    entries,
    manualReview,
    stats: {
      totalRows,
      acceptedCount,
      deniedCount,
      pending,
      conflicting,
      blankId,
      invalidId,
      duplicates
    }
  };
};

const fetchSheetCsv = async (sheetInput) => {
  const { csvUrl, sheetKey } = parseSheetRef(sheetInput);
  let response;

  try {
    response = await fetch(csvUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "text/csv,text/plain;q=0.9,*/*;q=0.8" }
    });
  } catch (error) {
    throw new Error(`Could not reach Google Sheets: ${error.message || "network error"}`);
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error(
      "Google Sheet access was denied. Open the sheet -> Share -> set General access to 'Anyone with the link' (Viewer)."
    );
  }
  if (response.status === 404) {
    throw new Error("Google Sheet was not found. Check the sheet link or ID.");
  }
  if (!response.ok) {
    throw new Error(`Google Sheets returned HTTP ${response.status}.`);
  }

  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  const body = await response.text();
  const looksHtml =
    contentType.includes("text/html") ||
    /^\s*<!doctype\s+html/i.test(body) ||
    /^\s*<html/i.test(body) ||
    (response.url && response.url.includes("accounts.google.com"));

  if (looksHtml) {
    throw new Error(
      "Google Sheet is private (returned a login page instead of CSV). Open the sheet -> Share -> change General access to 'Anyone with the link' (Viewer), then try again."
    );
  }

  return { csvText: body, sheetKey };
};

const fetchSheetApplications = async (sheetInput) => {
  const { csvText, sheetKey } = await fetchSheetCsv(sheetInput);
  return { ...parseSheetApplications(csvText), sheetKey };
};

const getSheetNotificationMap = (guildId, sheetKey) => {
  const guildBucket = getGuildBucket(botState.sheetNotifications, guildId);
  if (!guildBucket[sheetKey] || typeof guildBucket[sheetKey] !== "object") {
    guildBucket[sheetKey] = {};
  }
  return guildBucket[sheetKey];
};

const hasSheetNotification = (notifiedMap, userId, status, roleId) => {
  if (!notifiedMap || !userId || !roleId) return false;
  const bucket = notifiedMap[userId] && notifiedMap[userId][status];
  return Boolean(bucket && typeof bucket === "object" && bucket[roleId]);
};

const markSheetNotified = (guildId, sheetKey, userId, status, roleId) => {
  if (!guildId || !sheetKey || !userId || !roleId) return;
  const map = getSheetNotificationMap(guildId, sheetKey);
  if (!map[userId] || typeof map[userId] !== "object") {
    map[userId] = {};
  }
  if (!map[userId][status] || typeof map[userId][status] !== "object") {
    map[userId][status] = {};
  }
  map[userId][status][roleId] = Date.now();
  saveBotState(botState);
};

const collectSheetAppTargets = async (
  guild,
  entries,
  { sheetKey, status, roleId, cacheRoleId, skipExisting, amount = null }
) => {
  await guild.members.fetch().catch(() => false);

  const scopeRoleId = cacheRoleId || roleId;
  const acceptedIds = new Set(
    entries.filter((entry) => entry.status === "accepted").map((entry) => entry.userId)
  );
  const notifiedMap = sheetKey ? getSheetNotificationMap(guild.id, sheetKey) : {};
  const matched = entries.filter((entry) => entry.status === status);
  const eligible = [];
  const manualReview = [];
  let notInServer = 0;
  let bots = 0;
  let alreadyHasRole = 0;
  let alreadyNotified = 0;

  for (const entry of matched) {
    const member =
      guild.members.cache.get(entry.userId) ||
      (await guild.members.fetch(entry.userId).catch(() => null));

    if (!member) {
      notInServer += 1;
      const fetchedUser =
        guild.client && guild.client.users && typeof guild.client.users.fetch === "function"
          ? await guild.client.users.fetch(entry.userId).catch(() => null)
          : null;
      manualReview.push({
        rowNumber: entry.rowNumber || "?",
        userId: entry.userId,
        username: formatDisplayUsername(
          entry.discordUsername || fetchedUser?.tag || "",
          entry.minecraftUsername
        ),
        discordUsername: entry.discordUsername || fetchedUser?.tag || "",
        minecraftUsername: entry.minecraftUsername || "",
        status: entry.status,
        decisionLabel: entry.status === "accepted" ? "Accepted" : "Denied",
        reason: fetchedUser
          ? "Not in server (left or never joined)"
          : "Unknown Discord ID (no Discord user found)"
      });
      continue;
    }

    if (member.user.bot) {
      bots += 1;
      continue;
    }

    if (
      status === "denied" &&
      (acceptedIds.has(entry.userId) ||
        hasSheetNotification(notifiedMap, entry.userId, "accepted", scopeRoleId))
    ) {
      alreadyNotified += 1;
      continue;
    }

    if (skipExisting && hasSheetNotification(notifiedMap, entry.userId, status, scopeRoleId)) {
      alreadyNotified += 1;
      continue;
    }

    const hasRole = roleId ? member.roles.cache.has(roleId) : false;
    if (status === "accepted" && roleId && skipExisting && hasRole) {
      alreadyHasRole += 1;
      continue;
    }

    eligible.push({
      userId: member.id,
      discordUsername: entry.discordUsername || member.user.tag,
      minecraftUsername: entry.minecraftUsername || "",
      alreadyHasRole: hasRole
    });
  }

  const targets = amount ? eligible.slice(0, amount) : eligible;
  const hasRoleToRemove = targets.filter((target) => target.alreadyHasRole).length;

  return {
    targets,
    eligibleCount: eligible.length,
    matchedCount: matched.length,
    notInServer,
    bots,
    alreadyHasRole,
    hasRoleToRemove,
    alreadyNotified,
    manualReview
  };
};

const createSheetAppConfirmRow = (job) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sheetapps:confirm:${job.id}`)
      .setLabel(`Confirm (${job.targets.length})`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(job.targets.length === 0),
    new ButtonBuilder()
      .setCustomId(`sheetapps:list:${job.id}:0`)
      .setLabel(`View / Edit List (${job.targets.length})`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(job.targets.length === 0),
    new ButtonBuilder()
      .setCustomId(`sheetapps:cancel:${job.id}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Danger)
  );

const createManualReviewEmbed = (manualReview, targetStatus) => {
  if (!manualReview || !manualReview.length) return null;

  const sorted = [...manualReview].sort((a, b) => {
    const aMatch = a.status === targetStatus ? 0 : 1;
    const bMatch = b.status === targetStatus ? 0 : 1;
    if (aMatch !== bMatch) return aMatch - bMatch;
    return a.rowNumber - b.rowNumber;
  });

  const lines = [];
  let length = 0;
  let shown = 0;

  for (const entry of sorted) {
    const idPart = entry.userId ? ` (\`${entry.userId}\`)` : "";
    const line = `- Row ${entry.rowNumber}: **${entry.username}**${idPart} (${entry.decisionLabel}) — ${entry.reason} — **Needs manual review**`;
    if (length + line.length + 1 > 3800) break;
    lines.push(line);
    length += line.length + 1;
    shown += 1;
  }

  if (shown < sorted.length) {
    lines.push(`...and ${sorted.length - shown} more row(s) needing manual review.`);
  }

  return createCoolEmbed({
    title: `Manual Review Needed (${sorted.length})`,
    description: lines.join("\n"),
    color: COLORS.warning,
    thumbnail: config.rulesThumbnailUrl
  });
};

const createSheetAppPreviewEmbed = (job, { dryRun = false, started = false } = {}) => {
  const title = dryRun
    ? "Sheet Applications Dry Run"
    : started
      ? "Sheet Applications Processing"
      : "Confirm Sheet Applications Run";
  const statusLabel = job.status === "accepted" ? "Accepted" : "Denied";
  const etaMs = Math.max(0, (job.targets.length - 1) * SHEET_PROCESS_DELAY_MS);
  const previewLimit = dryRun ? 40 : 20;
  const targetPreview = job.targets.length
    ? job.targets
        .slice(0, previewLimit)
        .map((target) => `<@${target.userId}>`)
        .join(", ") +
      (job.targets.length > previewLimit ? ` ...(+${job.targets.length - previewLimit} more)` : "")
    : "No targets";
  const toProcessText =
    job.amount && job.summary.eligibleCount > job.targets.length
      ? `${job.targets.length} of ${job.summary.eligibleCount} eligible (limit ${job.amount})`
      : `${job.targets.length}`;
  const isAccepted = job.status === "accepted";
  const roleFieldName = isAccepted ? "Role To Assign" : "Role To Remove (If Held)";
  const roleValue = job.roleId
    ? `<@&${job.roleId}>`
    : job.cacheRoleId
      ? `None (Denied — cached for <@&${job.cacheRoleId}>)`
      : "None (Denied — DM only)";
  const roleCountFieldName = isAccepted ? "Already Had Role" : "Has Role To Remove";
  const roleCountValue = isAccepted
    ? `${job.summary.alreadyHasRole}`
    : `${job.targets.filter((target) => target.alreadyHasRole).length}`;

  return createCoolEmbed({
    title,
    color: dryRun ? COLORS.warning : started ? COLORS.success : COLORS.brand,
    description: truncateForEmbed(job.message, 1800),
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Sheet Status", value: statusLabel, inline: true },
      { name: roleFieldName, value: roleValue, inline: true },
      { name: "To Process", value: toProcessText, inline: true },
      { name: "Already Notified", value: `${job.summary.alreadyNotified}`, inline: true },
      { name: roleCountFieldName, value: roleCountValue, inline: true },
      { name: "Not In Server / ETA", value: `${job.summary.notInServer} / ${formatDurationShort(etaMs)}`, inline: true },
      {
        name: "Sheet Breakdown",
        value: `Rows: ${job.stats.totalRows} | Accepted: ${job.stats.acceptedCount} | Denied: ${job.stats.deniedCount} | Pending: ${job.stats.pending} | Conflict: ${job.stats.conflicting} | Blank ID: ${job.stats.blankId} | Invalid ID: ${job.stats.invalidId}`,
        inline: false
      },
      { name: "Targets Preview", value: truncateForEmbed(targetPreview, 1000), inline: false }
    ]
  }).setFooter({
    text: `${SHEET_PROCESS_DELAY_MS / 1000}s between DMs | Skip existing: ${job.skipExisting ? "Yes" : "No"}`
  });
};

const createSheetAppSummaryPayload = (job, { notice = null } = {}) =>
  withBrandAssets({
    content: notice || null,
    embeds: [createSheetAppPreviewEmbed(job)],
    components: [createSheetAppConfirmRow(job)]
  });

const createSheetAppListPayload = (job, page = 0, { notice = null } = {}) => {
  const totalPages = Math.max(1, Math.ceil(job.targets.length / LIST_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * LIST_PAGE_SIZE;
  const pageTargets = job.targets.slice(start, start + LIST_PAGE_SIZE);
  const statusLabel = job.status === "accepted" ? "Accepted" : "Denied";

  const lines = pageTargets.length
    ? pageTargets.map((target, index) => {
        const mcPart = target.minecraftUsername ? ` | MC: \`${target.minecraftUsername}\`` : "";
        const rolePart =
          job.status === "denied" && target.alreadyHasRole ? " *(will remove role)*" : "";
        return `${start + index + 1}. <@${target.userId}> — \`${target.discordUsername}\`${mcPart}${rolePart}`;
      })
    : ["No applicants remain in this DM list."];

  const embed = createCoolEmbed({
    title: `DM Target List — ${statusLabel} (${job.targets.length} total)`,
    description: truncateForEmbed(lines.join("\n"), 4000),
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl
  }).setFooter({
    text: `Page ${safePage + 1}/${totalPages} | Select people below to remove them before confirming`
  });

  const components = [];

  if (pageTargets.length) {
    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId(`sheetapps:remove:${job.id}:${safePage}`)
      .setPlaceholder("Select people to remove from this DM list...")
      .setMinValues(1)
      .setMaxValues(pageTargets.length)
      .addOptions(
        pageTargets.map((target) => ({
          label: truncateForEmbed(target.discordUsername || target.userId, 100),
          description: truncateForEmbed(
            `ID: ${target.userId}${target.minecraftUsername ? ` | MC: ${target.minecraftUsername}` : ""}`,
            100
          ),
          value: target.userId
        }))
      );
    components.push(new ActionRowBuilder().addComponents(selectMenu));
  }

  components.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`sheetapps:list:${job.id}:${safePage - 1}`)
        .setLabel("Prev")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage === 0),
      new ButtonBuilder()
        .setCustomId(`sheetapps:list:${job.id}:${safePage + 1}`)
        .setLabel("Next")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage >= totalPages - 1),
      new ButtonBuilder()
        .setCustomId(`sheetapps:summary:${job.id}`)
        .setLabel("Back")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`sheetapps:confirm:${job.id}`)
        .setLabel(`Confirm (${job.targets.length})`)
        .setStyle(ButtonStyle.Success)
        .setDisabled(job.targets.length === 0),
      new ButtonBuilder()
        .setCustomId(`sheetapps:cancel:${job.id}`)
        .setLabel("Cancel")
        .setStyle(ButtonStyle.Danger)
    )
  );

  return withBrandAssets({
    content: notice || null,
    embeds: [embed],
    components
  });
};

const createSheetAppDmPayload = (job) => ({
  content: job.message,
  allowedMentions: { parse: [] }
});

const refreshJobTimeout = (job) => {
  if (job.timeout) clearTimeout(job.timeout);
  const timeout = setTimeout(() => pendingSheetAppJobs.delete(job.id), JOB_TTL_MS);
  if (typeof timeout.unref === "function") timeout.unref();
  job.timeout = timeout;
};

const storeSheetAppJob = (job) => {
  const stored = { ...job };
  refreshJobTimeout(stored);
  pendingSheetAppJobs.set(job.id, stored);
};

const getSheetAppJob = (jobId) => {
  const job = pendingSheetAppJobs.get(jobId);
  if (!job) return null;
  refreshJobTimeout(job);
  return job;
};

const consumeSheetAppJob = (jobId) => {
  const job = pendingSheetAppJobs.get(jobId);
  if (!job) return null;
  pendingSheetAppJobs.delete(jobId);
  if (job.timeout) clearTimeout(job.timeout);
  return job;
};

const removeTargetsFromJob = (job, userIds) => {
  const removeSet = new Set(userIds);
  const before = job.targets.length;
  job.targets = job.targets.filter((target) => !removeSet.has(target.userId));
  return before - job.targets.length;
};

const createSheetAppJob = ({
  guildId,
  channelId,
  createdById,
  sheetKey,
  roleId,
  cacheRoleId,
  message,
  status,
  amount,
  skipExisting,
  targets,
  summary,
  stats
}) => ({
  id: createRuntimeId(),
  guildId,
  channelId,
  createdById,
  sheetKey,
  roleId,
  cacheRoleId: cacheRoleId || roleId || null,
  message,
  status,
  amount,
  skipExisting,
  targets,
  summary,
  stats,
  createdAt: Date.now()
});

const formatFailureList = (entries, maxLength = 950) => {
  const lines = [];
  let length = 0;
  let shown = 0;

  for (const entry of entries) {
    const line = `- <@${entry.userId}> (${entry.detail})`;
    if (length + line.length + 1 > maxLength) break;
    lines.push(line);
    length += line.length + 1;
    shown += 1;
  }

  if (shown < entries.length) {
    lines.push(`...(+${entries.length - shown} more)`);
  }

  return lines.join("\n");
};

const runSheetAppJob = async (job, channel, confirmedById) => {
  const startedAt = Date.now();
  const isAccepted = job.status === "accepted";
  let roleAdded = 0;
  let roleRemoved = 0;
  let roleAlreadyHad = 0;
  let roleFailed = 0;
  let dmSent = 0;
  let dmFailed = 0;
  let notFound = 0;
  const dmFailedEntries = [];
  const roleFailedEntries = [];

  const guild = await getClient()
    .guilds.fetch(job.guildId)
    .catch(() => null);
  if (!guild) return;

  for (let index = 0; index < job.targets.length; index += 1) {
    const target = job.targets[index];
    const member =
      guild.members.cache.get(target.userId) ||
      (await guild.members.fetch(target.userId).catch(() => null));

    if (!member || member.user.bot) {
      notFound += 1;
    } else {
      let roleOutcome = "Role: None";
      if (job.roleId) {
        if (isAccepted) {
          if (member.roles.cache.has(job.roleId)) {
            roleAlreadyHad += 1;
            roleOutcome = "Role: Already had";
          } else {
            try {
              await member.roles.add(
                job.roleId,
                `Sheet application (${job.status}) processed by ${confirmedById}`
              );
              roleAdded += 1;
              roleOutcome = "Role: Added";
            } catch (error) {
              roleFailed += 1;
              roleOutcome = "Role: Failed to add";
              roleFailedEntries.push({
                userId: member.id,
                detail: `Add failed: ${truncateForEmbed(error.message || "Unknown error", 60)}`
              });
              console.error(`/checkapps role add failed for ${member.user.tag} (${member.id}):`, error);
            }
          }
        } else if (member.roles.cache.has(job.roleId)) {
          try {
            await member.roles.remove(
              job.roleId,
              `Sheet application (${job.status}) processed by ${confirmedById}`
            );
            roleRemoved += 1;
            roleOutcome = "Role: Removed";
          } catch (error) {
            roleFailed += 1;
            roleOutcome = "Role: Failed to remove";
            roleFailedEntries.push({
              userId: member.id,
              detail: `Remove failed: ${truncateForEmbed(error.message || "Unknown error", 60)}`
            });
            console.error(
              `/checkapps role remove failed for ${member.user.tag} (${member.id}):`,
              error
            );
          }
        } else {
          roleOutcome = "Role: Not held";
        }
      }

      try {
        await sendDmWithRetry(member.user, () => createSheetAppDmPayload(job));
        dmSent += 1;
        markSheetNotified(
          job.guildId,
          job.sheetKey,
          target.userId,
          job.status,
          job.cacheRoleId || job.roleId
        );
      } catch (error) {
        dmFailed += 1;
        const dmReason =
          error?.code === 50007
            ? "DMs closed"
            : truncateForEmbed(error?.message || "Unknown error", 60);
        dmFailedEntries.push({
          userId: member.id,
          detail: `${roleOutcome} | ${dmReason}`
        });
        console.error(`/checkapps DM failed for ${member.user.tag} (${member.id}):`, error);
      }
    }

    if (index < job.targets.length - 1) {
      await sleep(SHEET_PROCESS_DELAY_MS);
    }
  }

  const confirmer = await fetchUserSafe(confirmedById);
  const hasFailures = roleFailed > 0 || dmFailed > 0;
  const roleLabel = job.roleId ? `<@&${job.roleId}>` : "None (Denied — DM only)";
  const roleActionField = isAccepted
    ? { name: "Role Added", value: job.roleId ? `${roleAdded}` : "N/A", inline: true }
    : { name: "Role Removed", value: job.roleId ? `${roleRemoved}` : "N/A", inline: true };
  const failureFields = [];
  if (dmFailedEntries.length) {
    failureFields.push({
      name: `Failed DMs (${dmFailedEntries.length})`,
      value: formatFailureList(dmFailedEntries),
      inline: false
    });
  }
  if (roleFailedEntries.length) {
    failureFields.push({
      name: `Failed Role Updates (${roleFailedEntries.length})`,
      value: formatFailureList(roleFailedEntries),
      inline: false
    });
  }

  const finishedEmbed = createCoolEmbed({
    user: confirmer,
    title: "Sheet Applications Complete",
    description: `Finished processing **${isAccepted ? "Accepted" : "Denied"}** applicants from the Google Sheet.`,
    color: hasFailures ? COLORS.warning : COLORS.success,
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Role", value: roleLabel, inline: true },
      roleActionField,
      {
        name: isAccepted ? "Already Had Role" : "Role Action",
        value: isAccepted ? (job.roleId ? `${roleAlreadyHad}` : "N/A") : "Removed if held",
        inline: true
      },
      { name: "DMs Sent", value: `${dmSent}`, inline: true },
      { name: "DMs Failed", value: `${dmFailed}`, inline: true },
      { name: "Role Failed / Left", value: `${roleFailed} / ${notFound}`, inline: true },
      { name: "Duration", value: formatDurationShort(Date.now() - startedAt), inline: true },
      { name: "Confirmed By", value: `<@${confirmedById}>`, inline: true },
      ...failureFields
    ]
  });

  if (channel && channel.isTextBased()) {
    await channel.send(withBrandAssets({ embeds: [finishedEmbed] })).catch(() => null);
  }

  await sendActionLog({
    guild,
    executor: confirmer,
    type: hasFailures ? "warning" : "moderation",
    title: "Sheet Applications Processed",
    description: `/checkapps (${job.status}) completed by <@${confirmedById}>`,
    fields: [
      { name: "Role", value: roleLabel, inline: true },
      roleActionField,
      { name: "DMs Sent", value: `${dmSent}`, inline: true },
      { name: "DMs Failed", value: `${dmFailed}`, inline: true },
      { name: "Role Failed", value: `${roleFailed}`, inline: true },
      ...failureFields
    ]
  });

  return {
    roleAdded,
    roleRemoved,
    roleAlreadyHad,
    roleFailed,
    dmSent,
    dmFailed,
    notFound
  };
};

module.exports = {
  pendingSheetAppJobs,
  parseSheetRef,
  buildSheetCsvUrl,
  parseCsv,
  normalizeHeader,
  findColumnIndex,
  parseSheetFlag,
  fetchSheetCsv,
  parseSheetApplications,
  fetchSheetApplications,
  getSheetNotificationMap,
  hasSheetNotification,
  markSheetNotified,
  collectSheetAppTargets,
  createSheetAppConfirmRow,
  createManualReviewEmbed,
  createSheetAppPreviewEmbed,
  createSheetAppSummaryPayload,
  createSheetAppListPayload,
  createSheetAppDmPayload,
  storeSheetAppJob,
  getSheetAppJob,
  consumeSheetAppJob,
  removeTargetsFromJob,
  createSheetAppJob,
  runSheetAppJob
};
