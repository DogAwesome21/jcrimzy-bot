"use strict";

const { caseState, saveCaseState } = require("../../services/storage");

const CASE_TYPES = ["warn", "note", "timeout", "untimeout", "kick", "ban", "unban", "automod"];
const MAX_TEXT = 1000;

const listeners = new Set();

const clip = (value, max) => {
  const text = String(value === undefined || value === null ? "" : value).trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

const onCasesChanged = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const addCase = ({
  type,
  userId,
  userName,
  moderatorId = null,
  moderatorName = null,
  reason = "",
  source,
  durationMs,
  rule,
  action,
  channelId,
  excerpt
}) => {
  if (!CASE_TYPES.includes(type)) throw new Error(`Unknown case type "${type}".`);
  if (!userId) throw new Error("A case needs a user.");

  const entry = {
    number: caseState.nextNumber,
    type,
    userId: String(userId),
    userName: clip(userName, 100) || null,
    moderatorId: moderatorId ? String(moderatorId) : null,
    moderatorName: clip(moderatorName, 100) || null,
    reason: clip(reason, MAX_TEXT) || null,
    source: source || "discord",
    createdAt: Date.now()
  };
  if (Number.isFinite(durationMs) && durationMs > 0) entry.durationMs = Math.round(durationMs);
  if (rule) entry.rule = String(rule);
  if (action) entry.action = String(action);
  if (channelId) entry.channelId = String(channelId);
  if (excerpt) entry.excerpt = clip(excerpt, 300);

  caseState.cases.push(entry);
  caseState.nextNumber += 1;
  saveCaseState(caseState);

  for (const listener of listeners) {
    try {
      listener(entry);
    } catch (error) {
      console.error("A cases listener failed:", error);
    }
  }
  return entry;
};

const recordCase = (data) => {
  try {
    return addCase(data);
  } catch (error) {
    console.error("Could not record a moderation case:", error);
    return null;
  }
};

const recordAuditCase = ({ type, user, found, reason, durationMs, botId }) => {
  const executor = found && found.executor;
  if (executor && executor.id === botId) return null;
  return recordCase({
    type,
    userId: user.id,
    userName: user.tag,
    moderatorId: executor ? executor.id : null,
    moderatorName: executor ? executor.tag : null,
    reason: reason || (found && found.reason) || "",
    source: "discord",
    durationMs
  });
};

const recentCases = (limit) => caseState.cases.slice(-limit).reverse();

const totalCases = () => caseState.cases.length;

const casesForUser = (userId) => caseState.cases.filter((entry) => entry.userId === userId);

module.exports = {
  CASE_TYPES,
  addCase,
  recordCase,
  recordAuditCase,
  onCasesChanged,
  recentCases,
  totalCases,
  casesForUser
};
