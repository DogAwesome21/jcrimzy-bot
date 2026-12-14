"use strict";

const pkg = require("../../../package.json");
const config = require("../../config");
const { onCasesChanged } = require("../../features/moderation/cases");
const websiteApi = require("../websiteApi");
const { processJob, processStructuredJob } = require("./jobs");
const { buildCasesSnapshot, buildSnapshot } = require("./snapshot");
const { KEYS, command, isConfigured: isUpstashConfigured } = require("./upstash");

const HEARTBEAT_MS = 60 * 1000;
const SNAPSHOT_REFRESH_MS = 5 * 60 * 1000;
const RESULT_LIFETIME_SECONDS = 300;
const MAX_JOBS_PER_TICK = 20;
const ERROR_LOG_INTERVAL_MS = 5 * 60 * 1000;

let timer = null;
let busy = false;
let listening = false;
let casesDirty = true;
let snapshotDirty = true;
let lastHeartbeat = 0;
let lastSnapshot = 0;
let lastErrorLog = 0;

const pollMs = () => {
  const seconds = Number.parseInt(process.env.WEBSYNC_POLL_SECONDS, 10);
  return (Number.isFinite(seconds) ? Math.min(120, Math.max(5, seconds)) : 10) * 1000;
};

const getGuild = (client) =>
  config.guildId ? client.guilds.cache.get(config.guildId) : client.guilds.cache.first();

const tickWebsiteApi = async (client, guild) => {
  const now = Date.now();
  const body = {
    heartbeat: {
      botId: client.user.id,
      botTag: client.user.tag,
      guildId: guild.id,
      guildName: guild.name,
      memberCount: guild.memberCount,
      version: pkg.version
    }
  };

  if (snapshotDirty || now - lastSnapshot >= SNAPSHOT_REFRESH_MS) {
    body.snapshot = await buildSnapshot(client, guild);
  }
  if (casesDirty) {
    body.cases = buildCasesSnapshot();
  }

  const syncRes = await websiteApi.syncState(body);
  if (body.snapshot) {
    snapshotDirty = false;
    lastSnapshot = now;
  }
  if (body.cases) {
    casesDirty = false;
  }
  lastHeartbeat = now;

  const jobs = Array.isArray(syncRes.jobs) ? syncRes.jobs.slice(0, MAX_JOBS_PER_TICK) : [];
  if (jobs.length === 0) return;

  const results = [];
  for (const job of jobs) {
    const processed = await processStructuredJob(client, guild, job);
    if (!processed) continue;
    if (processed.result.ok && !processed.isNotification) {
      snapshotDirty = true;
    }
    const { ok, message, ...extra } = processed.result;
    results.push({ id: processed.id, ok: Boolean(ok), message: String(message || ""), extra });
  }

  if (results.length > 0) {
    await websiteApi.reportJobResults(results);
  }

  // Push fresh snapshot/cases immediately after state-mutating admin commands
  if (snapshotDirty || casesDirty) {
    const followUp = { heartbeat: body.heartbeat };
    if (snapshotDirty) followUp.snapshot = await buildSnapshot(client, guild);
    if (casesDirty) followUp.cases = buildCasesSnapshot();
    await websiteApi.syncState(followUp);
    if (followUp.snapshot) {
      snapshotDirty = false;
      lastSnapshot = Date.now();
    }
    if (followUp.cases) casesDirty = false;
  }
};

const publishLegacyChanges = async (client, guild, { force = false } = {}) => {
  const now = Date.now();
  if (snapshotDirty || force || now - lastSnapshot >= SNAPSHOT_REFRESH_MS) {
    const snapshot = await buildSnapshot(client, guild);
    await command(["SET", KEYS.snapshot, JSON.stringify(snapshot)]);
    snapshotDirty = false;
    lastSnapshot = now;
  }
  if (casesDirty) {
    await command(["SET", KEYS.cases, JSON.stringify(buildCasesSnapshot())]);
    casesDirty = false;
  }
};

const tickLegacyUpstash = async (client, guild) => {
  for (let i = 0; i < MAX_JOBS_PER_TICK; i += 1) {
    const raw = await command(["LPOP", KEYS.queue]);
    if (!raw) break;
    const processed = await processJob(client, guild, raw);
    if (!processed) {
      console.warn("[websync] Ignored a queue entry that was not valid or not signed.");
      continue;
    }
    if (processed.result.ok) snapshotDirty = true;
    await publishLegacyChanges(client, guild);
    await command([
      "SET",
      KEYS.result(processed.id),
      JSON.stringify(processed.result),
      "EX",
      String(RESULT_LIFETIME_SECONDS)
    ]);
  }

  await publishLegacyChanges(client, guild);
  const now = Date.now();
  if (now - lastHeartbeat >= HEARTBEAT_MS) {
    await command(["SET", KEYS.heartbeat, String(now), "EX", "180"]);
    lastHeartbeat = now;
  }
};

const tick = async (client) => {
  if (busy) return;
  busy = true;
  try {
    const guild = getGuild(client);
    if (!guild) return;

    if (websiteApi.isConfigured()) {
      await tickWebsiteApi(client, guild);
    } else if (isUpstashConfigured()) {
      await tickLegacyUpstash(client, guild);
    }
  } catch (error) {
    if (Date.now() - lastErrorLog >= ERROR_LOG_INTERVAL_MS) {
      console.error("[websync] Sync with the website failed:", error.message);
      lastErrorLog = Date.now();
    }
  } finally {
    busy = false;
  }
};

const stopWebSync = () => {
  if (timer) clearInterval(timer);
  timer = null;
};

const startWebSync = (client) => {
  const useWebsiteApi = websiteApi.isConfigured();
  const useLegacy = !useWebsiteApi && isUpstashConfigured();

  if (!useWebsiteApi && !useLegacy) {
    console.log(
      "[websync] Website sync is off (set WEBSITE_URL and WEBSITE_BOT_API_KEY to connect to jcrimzy.com)."
    );
    return;
  }

  stopWebSync();
  if (!listening) {
    onCasesChanged(() => {
      casesDirty = true;
    });
    listening = true;
  }
  casesDirty = true;
  snapshotDirty = true;
  timer = setInterval(() => tick(client), pollMs());
  timer.unref();
  tick(client);

  const mode = useWebsiteApi ? `Website API (${websiteApi.getBaseUrl()})` : "Legacy Upstash Redis";
  console.log(`[websync] Connected via ${mode} (checking every ${pollMs() / 1000}s).`);
};

module.exports = { startWebSync, stopWebSync, tick };
