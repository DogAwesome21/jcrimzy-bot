"use strict";

const fs = require("node:fs");
const path = require("node:path");
const config = require("../../config");
const { botState, saveBotState, ticketState, saveTicketState } = require("../../services/storage");
const { getClient } = require("../../client/instance");
const {
  getChannelMap,
  getReactionRoleStore,
  forgetReactionRoleMessage
} = require("../reactionRoles/reactionRoles");
const { createSafeInterval } = require("../../utils/scheduler");

const DAY_MS = 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;
const LIVE_FILE_PATTERN = /\.json$/;

const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;

let timer = null;
let firstRunTimer = null;

const cleanGiveaways = (now, dryRun) => {
  const result = { entriesDropped: 0, entriesFreed: 0, removed: 0 };
  const entryMs = config.giveawayEntryRetentionDays * DAY_MS;
  const recordMs = config.giveawayRetentionDays * DAY_MS;

  for (const [id, giveaway] of Object.entries(botState.giveaways)) {

    if (!giveaway || !giveaway.ended || !Number.isFinite(giveaway.endedAt)) continue;
    const age = now - giveaway.endedAt;

    if (age >= recordMs) {
      result.removed += 1;
      if (!dryRun) delete botState.giveaways[id];
      continue;
    }

    const entryCount = Object.keys(giveaway.entries || {}).length;
    if (age >= entryMs && entryCount > 0) {
      result.entriesDropped += 1;
      result.entriesFreed += entryCount;
      if (!dryRun) {
        giveaway.entryCount = entryCount;
        giveaway.entries = {};
        giveaway.entriesPruned = true;
      }
    }
  }
  return result;
};

const cleanStaleFiles = (now, dryRun) => {
  const result = { removed: 0 };
  let names;
  try {
    names = fs.readdirSync(config.DATA_DIR);
  } catch (error) {
    if (error && error.code === "ENOENT") return result;
    throw error;
  }

  for (const name of names) {
    const isTemp = name.endsWith(".tmp");
    const isCorruptCopy = name.includes(".corrupt-");
    if ((!isTemp && !isCorruptCopy) || (LIVE_FILE_PATTERN.test(name) && !isCorruptCopy)) continue;

    const file = path.join(config.DATA_DIR, name);
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;

    const maxAge = isTemp ? DAY_MS : config.staleFileRetentionDays * DAY_MS;
    if (now - stat.mtimeMs < maxAge) continue;

    result.removed += 1;
    if (!dryRun) {
      try {
        fs.unlinkSync(file);
      } catch (error) {
        console.error(`Data cleanup could not delete ${name}:`, error.message);
        result.removed -= 1;
      }
    }
  }
  return result;
};

const pruneZeroValues = (object, dryRun) => {
  let removed = 0;
  for (const [key, value] of Object.entries(object || {})) {
    if (value === 0) {
      removed += 1;
      if (!dryRun) delete object[key];
    }
  }
  return removed;
};

const cleanCounting = (dryRun) => ({
  zeroSavesRemoved: pruneZeroValues(botState.counting && botState.counting.saves, dryRun)
});

const cleanWarnings = (dryRun) => {
  let zerosRemoved = 0;
  for (const guildWarnings of Object.values(botState.warnings)) {
    zerosRemoved += pruneZeroValues(guildWarnings, dryRun);
  }
  return { zerosRemoved };
};

const noteCountedNumber = () => {
  if (!config.dataCleanupEnabled) return;
  const counting = botState.counting;
  counting.countedSinceCleanup = (Number(counting.countedSinceCleanup) || 0) + 1;
  if (counting.countedSinceCleanup < config.countingCleanupEvery) return;
  counting.countedSinceCleanup = 0;
  cleanCounting(false);
};

const isLiveClient = (client) => Boolean(client && typeof client.isReady === "function" && client.isReady());

const runLiveChecks = async ({ client = getClient(), dryRun = false } = {}) => {
  const report = { checked: false, tickets: { removed: 0 }, reactionRoles: { removed: 0 } };
  if (!isLiveClient(client)) return report;
  report.checked = true;

  for (const channelId of Object.keys(ticketState.tickets)) {
    try {
      await client.channels.fetch(channelId);
    } catch (error) {
      if (error && error.code === UNKNOWN_CHANNEL) {
        report.tickets.removed += 1;
        if (!dryRun) delete ticketState.tickets[channelId];
      }
    }
  }

  for (const guildId of Object.keys(botState.reactionRoles)) {
    const store = getReactionRoleStore(guildId);
    for (const messageId of Object.keys(store)) {
      const channelId = getChannelMap()[messageId];
      if (!channelId) continue;

      let gone = false;
      try {
        const channel = await client.channels.fetch(channelId);
        if (channel && channel.isTextBased()) await channel.messages.fetch(messageId);
      } catch (error) {
        gone = Boolean(error) && (error.code === UNKNOWN_CHANNEL || error.code === UNKNOWN_MESSAGE);
      }
      if (gone) {
        report.reactionRoles.removed += 1;
        if (!dryRun) forgetReactionRoleMessage(guildId, messageId);
      }
    }
  }

  if (!dryRun) {
    if (report.tickets.removed > 0) saveTicketState(ticketState);
    if (report.reactionRoles.removed > 0) saveBotState(botState);
  }
  return report;
};

const runDataCleanup = ({ dryRun = false, now = Date.now() } = {}) => {
  const giveaways = cleanGiveaways(now, dryRun);
  const counting = cleanCounting(dryRun);
  const warnings = cleanWarnings(dryRun);
  const files = cleanStaleFiles(now, dryRun);

  const stateChanged =
    giveaways.entriesDropped > 0 ||
    giveaways.removed > 0 ||
    counting.zeroSavesRemoved > 0 ||
    warnings.zerosRemoved > 0;
  if (!dryRun && stateChanged) saveBotState(botState);
  return { dryRun, giveaways, counting, warnings, files };
};

const hasChanges = (report) =>
  report.giveaways.entriesDropped > 0 ||
  report.giveaways.removed > 0 ||
  report.counting.zeroSavesRemoved > 0 ||
  report.warnings.zerosRemoved > 0 ||
  report.files.removed > 0 ||
  report.tickets.removed > 0 ||
  report.reactionRoles.removed > 0;

const describe = (report) =>
  `giveaway entrant lists dropped: ${report.giveaways.entriesDropped} ` +
  `(${report.giveaways.entriesFreed} entries), giveaways removed: ${report.giveaways.removed}, ` +
  `unused counting saves: ${report.counting.zeroSavesRemoved}, empty warning counts: ${report.warnings.zerosRemoved}, ` +
  `dead tickets: ${report.tickets.removed}, dead reaction roles: ${report.reactionRoles.removed}, ` +
  `leftover files deleted: ${report.files.removed}`;

const runScheduled = async () => {
  if (!config.dataCleanupEnabled) return;
  const report = runDataCleanup();
  const live = await runLiveChecks();
  report.tickets = live.tickets;
  report.reactionRoles = live.reactionRoles;
  if (hasChanges(report)) console.log(`Data cleanup: ${describe(report)}`);
};

const startDataCleanup = () => {
  stopDataCleanup();
  firstRunTimer = setTimeout(() => {
    runScheduled().catch((error) => console.error("Data cleanup failed:", error));
  }, FIRST_RUN_DELAY_MS);
  if (typeof firstRunTimer.unref === "function") firstRunTimer.unref();
  timer = createSafeInterval("data-cleanup", runScheduled, RUN_EVERY_MS);
};

const stopDataCleanup = () => {
  if (timer) clearInterval(timer);
  if (firstRunTimer) clearTimeout(firstRunTimer);
  timer = null;
  firstRunTimer = null;
};

module.exports = {
  runDataCleanup,
  runLiveChecks,
  noteCountedNumber,
  startDataCleanup,
  stopDataCleanup
};
