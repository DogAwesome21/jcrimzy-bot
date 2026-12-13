"use strict";

const config = require("../../config/index");
const { botState, getGuildBucket } = require("../../services/storage");

const getXpData = (guildId, userId) => {
  if (!botState.xp[guildId]) botState.xp[guildId] = {};

  if (!botState.xp[guildId][userId]) {
    botState.xp[guildId][userId] = {
      xp: 0,
      lastMessageAt: 0
    };
  }

  return botState.xp[guildId][userId];
};

const xpNeeded = (level) => {
  return Math.floor(80 * level ** 1.8);
};

const getLevelFromXp = (xp) => {
  let level = 0;
  while (xp >= xpNeeded(level + 1)) {
    level++;
  }
  return level;
};

const levelToXp = (level) => {
  const safeLevel = Math.max(0, Math.floor(level));
  return safeLevel <= 0 ? 0 : xpNeeded(safeLevel);
};

const randomXpGain = () =>
  Math.floor(Math.random() * (config.XP_MAX_GAIN - config.XP_MIN_GAIN + 1)) + config.XP_MIN_GAIN;

const getSortedXpEntries = (guildId) => {
  const guildXp = getGuildBucket(botState.xp, guildId);

  return Object.entries(guildXp)
    .sort(([, a], [, b]) => (b.xp || 0) - (a.xp || 0))
    .map(([userId, data]) => ({
      userId,
      xp: data.xp || 0,
      level: getLevelFromXp(data.xp || 0)
    }));
};

module.exports = {
  getXpData,
  xpNeeded,
  getLevelFromXp,
  levelToXp,
  randomXpGain,
  getSortedXpEntries
};
