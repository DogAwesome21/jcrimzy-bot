"use strict";

const config = require("../../config");
const { onCasesChanged } = require("../../features/moderation/cases");
const { processJob } = require("./jobs");
const { buildCasesSnapshot, buildSnapshot } = require("./snapshot");
const { KEYS, command, isConfigured } = require("./upstash");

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

const publishChanges = async (client, guild, { force = false } = {}) => {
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

const tick = async (client) => {
  if (busy) return;
  busy = true;
  try {
    const guild = getGuild(client);
    if (!guild) return;

    for (let i = 0; i < MAX_JOBS_PER_TICK; i += 1) {
      const raw = await command(["LPOP", KEYS.queue]);
      if (!raw) break;
      const processed = await processJob(client, guild, raw);
      if (!processed) {
        console.warn("[websync] Ignored a queue entry that was not valid or not signed.");
        continue;
      }
      if (processed.result.ok) snapshotDirty = true;
      await publishChanges(client, guild);
      await command([
        "SET",
        KEYS.result(processed.id),
        JSON.stringify(processed.result),
        "EX",
        String(RESULT_LIFETIME_SECONDS)
      ]);
    }

    await publishChanges(client, guild);
    const now = Date.now();
    if (now - lastHeartbeat >= HEARTBEAT_MS) {
      await command(["SET", KEYS.heartbeat, String(now), "EX", "180"]);
      lastHeartbeat = now;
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
  if (!isConfigured()) {
    console.log(
      "[websync] Website sync is off (set UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN and WEBSYNC_SECRET to turn it on)."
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
  console.log(`[websync] Website sync is on (checking every ${pollMs() / 1000}s).`);
};

module.exports = { startWebSync, stopWebSync };
