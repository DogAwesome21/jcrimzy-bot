"use strict";

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const { getClient } = require("../../client/instance");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const { sendActionLog } = require("../../services/actionLog");
const { fetchUserSafe } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");
const { createRuntimeId, truncateForEmbed } = require("../../utils/text");
const { formatDurationShort, sleep } = require("../../utils/time");
const { sendDmWithRetry } = require("../dmbot/dmbot");

const SNOWFLAKE = /^\d{15,25}$/;
const SHEET_ID_ONLY = /^[a-zA-Z0-9_-]{20,}$/;
const JOB_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const TRUTHY_FLAGS = new Set(["true", "yes", "1", "checked", "x"]);
const FALSY_FLAGS = new Set(["", "false", "no", "0", "unchecked"]);

const pendingSheetAppJobs = new Map();

const buildSheetCsvUrl = (rawInput) => {
  const raw = String(rawInput || "").trim();
  if (!raw) {
    throw new Error("No Google Sheet link or ID was provided.");
  }

  if (SHEET_ID_ONLY.test(raw)) {
    return `https://docs.google.com/spreadsheets/d/${raw}/export?format=csv`;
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
    return parsed.toString();
  }

  const match = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!match) {
    throw new Error("Could not find a spreadsheet ID in that Google Sheets link.");
  }

  const sheetId = match[1];
  const gidFromQuery = parsed.searchParams.get("gid");
  const gidFromHash = parsed.hash ? parsed.hash.match(/gid=(\d+)/)?.[1] : null;
  const gid = gidFromQuery || gidFromHash;

  return gid && /^\d+$/.test(gid)
    ? `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`
    : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`;
};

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
  if (!trimmed) return null;
  const mentionMatch = trimmed.match(/^<@!?(\d{15,25})>$/);
  const candidate = mentionMatch ? mentionMatch[1] : trimmed;
  return SNOWFLAKE.test(candidate) ? candidate : null;
};

const parseSheetFlag = (raw) => {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase();
  if (TRUTHY_FLAGS.has(normalized)) return true;
  if (FALSY_FLAGS.has(normalized)) return false;
  return false;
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

  const byUserId = new Map();
  let totalRows = 0;
  let invalidId = 0;
  let conflicting = 0;
  let pending = 0;
  let duplicates = 0;

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const cells = rows[rowIndex];
    totalRows += 1;

    const userId = extractDiscordId(cells[discordIdIndex]);
    if (!userId) {
      invalidId += 1;
      continue;
    }

    const accepted = acceptedIndex !== -1 ? parseSheetFlag(cells[acceptedIndex]) : false;
    const denied = deniedIndex !== -1 ? parseSheetFlag(cells[deniedIndex]) : false;

    if (accepted && denied) {
      conflicting += 1;
      byUserId.delete(userId);
      continue;
    }

    if (byUserId.has(userId)) {
      duplicates += 1;
    }

    if (!accepted && !denied) {
      pending += 1;
      byUserId.delete(userId);
      continue;
    }

    byUserId.set(userId, {
      userId,
      status: accepted ? "accepted" : "denied",
      discordUsername:
        discordUserIndex !== -1 ? String(cells[discordUserIndex] || "").trim() : "",
      minecraftUsername:
        minecraftUserIndex !== -1 ? String(cells[minecraftUserIndex] || "").trim() : ""
    });
  }

  const entries = [...byUserId.values()];
  const acceptedCount = entries.filter((entry) => entry.status === "accepted").length;
  const deniedCount = entries.filter((entry) => entry.status === "denied").length;

  return {
    entries,
    stats: {
      totalRows,
      acceptedCount,
      deniedCount,
      pending,
      conflicting,
      invalidId,
      duplicates
    }
  };
};

const fetchSheetApplications = async (sheetInput) => {
  const csvUrl = buildSheetCsvUrl(sheetInput);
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

  return parseSheetApplications(body);
};

const collectSheetAppTargets = async (guild, entries, { status, roleId, skipExisting }) => {
  await guild.members.fetch().catch(() => null);

  const matched = entries.filter((entry) => entry.status === status);
  const targets = [];
  let notInServer = 0;
  let bots = 0;
  let alreadyHasRole = 0;

  for (const entry of matched) {
    const member =
      guild.members.cache.get(entry.userId) ||
      (await guild.members.fetch(entry.userId).catch(() => null));

    if (!member) {
      notInServer += 1;
      continue;
    }

    if (member.user.bot) {
      bots += 1;
      continue;
    }

    const hasRole = member.roles.cache.has(roleId);
    if (skipExisting && hasRole) {
      alreadyHasRole += 1;
      continue;
    }

    targets.push({
      userId: member.id,
      discordUsername: entry.discordUsername || member.user.tag,
      minecraftUsername: entry.minecraftUsername || "",
      alreadyHasRole: hasRole
    });
  }

  return {
    targets,
    matchedCount: matched.length,
    notInServer,
    bots,
    alreadyHasRole
  };
};

const formatApplicantMessage = (template, target) =>
  String(template || "")
    .replaceAll("{user}", `<@${target.userId}>`)
    .replaceAll("{discord}", target.discordUsername || `<@${target.userId}>`)
    .replaceAll(
      "{minecraft}",
      target.minecraftUsername || target.discordUsername || `<@${target.userId}>`
    );

const createSheetAppConfirmRow = (jobId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sheetapps:confirm:${jobId}`)
      .setLabel("Confirm")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`sheetapps:cancel:${jobId}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Danger)
  );

const createSheetAppPreviewEmbed = (job, { dryRun = false, started = false } = {}) => {
  const title = dryRun
    ? "Sheet Applications Dry Run"
    : started
      ? "Sheet Applications Processing"
      : "Confirm Sheet Applications Run";
  const statusLabel = job.status === "accepted" ? "Accepted" : "Denied";
  const etaMs = Math.max(0, (job.targets.length - 1) * config.dmBotDelayMs);
  const targetPreview = job.targets.length
    ? job.targets
        .slice(0, 20)
        .map((target) => `<@${target.userId}>`)
        .join(", ")
    : "No targets";

  return createCoolEmbed({
    title,
    color: dryRun ? COLORS.warning : started ? COLORS.success : COLORS.brand,
    description: truncateForEmbed(job.message, 1800),
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Sheet Status", value: statusLabel, inline: true },
      { name: "Role To Assign", value: `<@&${job.roleId}>`, inline: true },
      { name: "To Process", value: `${job.targets.length}`, inline: true },
      { name: "Already Had Role", value: `${job.summary.alreadyHasRole}`, inline: true },
      { name: "Not In Server", value: `${job.summary.notInServer}`, inline: true },
      { name: "ETA", value: formatDurationShort(etaMs), inline: true },
      {
        name: "Sheet Breakdown",
        value: `Rows: ${job.stats.totalRows} | Accepted: ${job.stats.acceptedCount} | Denied: ${job.stats.deniedCount} | Pending: ${job.stats.pending} | Conflict: ${job.stats.conflicting} | Invalid ID: ${job.stats.invalidId}`,
        inline: false
      },
      { name: "Targets Preview", value: truncateForEmbed(targetPreview, 1000), inline: false }
    ]
  }).setFooter({
    text: `${Math.floor(config.dmBotDelayMs / 1000)}s between DMs | Skip existing role: ${job.skipExisting ? "Yes" : "No"}`
  });
};

const createSheetAppDmPayload = (job, target) =>
  withBrandAssets({
    embeds: [
      createCoolEmbed({
        title:
          job.title ||
          (job.status === "accepted" ? "Application Accepted" : "Application Update"),
        description: truncateForEmbed(formatApplicantMessage(job.message, target), 4000),
        color: job.status === "accepted" ? COLORS.success : COLORS.brand,
        thumbnail: config.rulesThumbnailUrl,
        image: config.welcomeBannerUrl
      }).setFooter({ text: "Jcrimzy Events Applications" })
    ],
    allowedMentions: { parse: [] }
  });

const storeSheetAppJob = (job) => {
  const timeout = setTimeout(() => pendingSheetAppJobs.delete(job.id), JOB_TTL_MS);
  if (typeof timeout.unref === "function") timeout.unref();
  pendingSheetAppJobs.set(job.id, { ...job, timeout });
};

const consumeSheetAppJob = (jobId) => {
  const job = pendingSheetAppJobs.get(jobId);
  if (!job) return null;
  pendingSheetAppJobs.delete(jobId);
  if (job.timeout) clearTimeout(job.timeout);
  return job;
};

const createSheetAppJob = ({
  guildId,
  channelId,
  createdById,
  roleId,
  message,
  title,
  status,
  skipExisting,
  targets,
  summary,
  stats
}) => ({
  id: createRuntimeId(),
  guildId,
  channelId,
  createdById,
  roleId,
  message,
  title,
  status,
  skipExisting,
  targets,
  summary,
  stats,
  createdAt: Date.now()
});

const runSheetAppJob = async (job, channel, confirmedById) => {
  const startedAt = Date.now();
  let roleAdded = 0;
  let roleAlreadyHad = 0;
  let roleFailed = 0;
  let dmSent = 0;
  let dmFailed = 0;
  let notFound = 0;

  const guild = await getClient()
    .guilds.fetch(job.guildId)
    .catch(() => null);
  if (!guild) return;

  for (let index = 0; index < job.targets.length; index += 1) {
    const target = job.targets[index];
    const member = await guild.members.fetch(target.userId).catch(() => null);

    if (!member || member.user.bot) {
      notFound += 1;
    } else {
      if (member.roles.cache.has(job.roleId)) {
        roleAlreadyHad += 1;
      } else {
        try {
          await member.roles.add(
            job.roleId,
            `Sheet application (${job.status}) processed by ${confirmedById}`
          );
          roleAdded += 1;
        } catch (error) {
          roleFailed += 1;
          console.error(`/checkapps role add failed for ${member.user.tag} (${member.id}):`, error);
        }
      }

      try {
        await sendDmWithRetry(member.user, () => createSheetAppDmPayload(job, target));
        dmSent += 1;
      } catch (error) {
        dmFailed += 1;
        console.error(`/checkapps DM failed for ${member.user.tag} (${member.id}):`, error);
      }
    }

    if (index < job.targets.length - 1) {
      await sleep(config.dmBotDelayMs);
    }
  }

  const confirmer = await fetchUserSafe(confirmedById);
  const hasFailures = roleFailed > 0 || dmFailed > 0;
  const finishedEmbed = createCoolEmbed({
    user: confirmer,
    title: "Sheet Applications Complete",
    description: `Finished processing **${job.status === "accepted" ? "Accepted" : "Denied"}** applicants from the Google Sheet.`,
    color: hasFailures ? COLORS.warning : COLORS.success,
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Role", value: `<@&${job.roleId}>`, inline: true },
      { name: "Role Added", value: `${roleAdded}`, inline: true },
      { name: "Already Had Role", value: `${roleAlreadyHad}`, inline: true },
      { name: "DMs Sent", value: `${dmSent}`, inline: true },
      { name: "DMs Failed", value: `${dmFailed}`, inline: true },
      { name: "Role Failed / Left", value: `${roleFailed} / ${notFound}`, inline: true },
      { name: "Duration", value: formatDurationShort(Date.now() - startedAt), inline: true },
      { name: "Confirmed By", value: `<@${confirmedById}>`, inline: true }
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
      { name: "Role", value: `<@&${job.roleId}>`, inline: true },
      { name: "Role Added", value: `${roleAdded}`, inline: true },
      { name: "DMs Sent", value: `${dmSent}`, inline: true },
      { name: "DMs Failed", value: `${dmFailed}`, inline: true },
      { name: "Role Failed", value: `${roleFailed}`, inline: true }
    ]
  });

  return {
    roleAdded,
    roleAlreadyHad,
    roleFailed,
    dmSent,
    dmFailed,
    notFound
  };
};

module.exports = {
  pendingSheetAppJobs,
  buildSheetCsvUrl,
  parseCsv,
  parseSheetApplications,
  fetchSheetApplications,
  collectSheetAppTargets,
  formatApplicantMessage,
  createSheetAppConfirmRow,
  createSheetAppPreviewEmbed,
  createSheetAppDmPayload,
  storeSheetAppJob,
  consumeSheetAppJob,
  createSheetAppJob,
  runSheetAppJob
};
