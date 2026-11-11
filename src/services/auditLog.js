"use strict";

const { AuditLogEvent, PermissionFlagsBits } = require("discord.js");
const { sleep } = require("../utils/time");

const SHARE_WINDOW_MS = 1500;
const inFlight = new Map();

const defaultDelay = () => {
  const fromEnv = Number.parseInt(process.env.AUDIT_LOG_DELAY_MS, 10);
  return Number.isFinite(fromEnv) && fromEnv >= 0 ? fromEnv : 1000;
};

const fetchRecentEntries = (guild) => {
  const cached = inFlight.get(guild.id);
  if (cached && Date.now() - cached.at < SHARE_WINDOW_MS) return cached.promise;

  const promise = guild.fetchAuditLogs({ limit: 25 }).then((logs) => [...logs.entries.values()]);
  inFlight.set(guild.id, { at: Date.now(), promise });
  promise.catch(() => inFlight.delete(guild.id));
  return promise;
};

const findAuditExecutor = async (
  guild,
  { types, targetId = null, maxAgeMs = 15000, filter = null }
) => {
  try {
    if (!guild) return null;
    const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
    if (!me || !me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;

    const delay = defaultDelay();
    if (delay > 0) await sleep(delay);

    const wanted = new Set(Array.isArray(types) ? types : [types]);
    const entries = await fetchRecentEntries(guild);
    const now = Date.now();
    const entry = entries.find(
      (candidate) =>
        wanted.has(candidate.action) &&
        candidate.executor &&
        now - candidate.createdTimestamp <= maxAgeMs &&
        (targetId === null || (candidate.target && candidate.target.id === targetId)) &&
        (!filter || filter(candidate))
    );
    return entry ? { executor: entry.executor, reason: entry.reason || null, entry } : null;
  } catch (error) {
    console.error("Audit log lookup failed:", error.message);
    return null;
  }
};

const auditChange = (found, key) => {
  const change =
    found && found.entry && found.entry.changes
      ? found.entry.changes.find((candidate) => candidate.key === key)
      : null;
  return change ? { old: change.old, new: change.new } : null;
};

const reported = new Map();
const MAX_REPORTED = 500;

const rememberReported = (entry) => {
  reported.set(entry.id, { count: (entry.extra && entry.extra.count) || 1, at: Date.now() });
  while (reported.size > MAX_REPORTED) reported.delete(reported.keys().next().value);
};

const notReportedYet = (entry) => !reported.has(entry.id);

const findMessageDeleter = async (guild, { authorId = null, channelId }) => {
  const now = Date.now();
  const found = await findAuditExecutor(guild, {
    types: AuditLogEvent.MessageDelete,
    targetId: authorId,
    maxAgeMs: Number.MAX_SAFE_INTEGER,
    filter: (entry) => {
      if (!entry.extra || !entry.extra.channel || entry.extra.channel.id !== channelId)
        return false;
      const previous = reported.get(entry.id);
      const count = entry.extra.count || 1;
      if (!previous) return now - entry.createdTimestamp <= 10000;
      return count > previous.count || now - previous.at <= 3000;
    }
  });
  if (found) rememberReported(found.entry);
  return found;
};

const findCountedAction = async (guild, { types, maxAgeMs = 5000 }) => {
  const now = Date.now();
  const found = await findAuditExecutor(guild, {
    types,
    maxAgeMs: Number.MAX_SAFE_INTEGER,
    filter: (entry) => {
      const previous = reported.get(entry.id);
      const count = (entry.extra && entry.extra.count) || 1;
      return previous ? count > previous.count : now - entry.createdTimestamp <= maxAgeMs;
    }
  });
  if (found) rememberReported(found.entry);
  return found;
};

const resetAuditCache = () => {
  inFlight.clear();
  reported.clear();
};

module.exports = {
  findAuditExecutor,
  findMessageDeleter,
  findCountedAction,
  auditChange,
  notReportedYet,
  rememberReported,
  resetAuditCache
};
