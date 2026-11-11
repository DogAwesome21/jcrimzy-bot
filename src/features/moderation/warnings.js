"use strict";

const { botState, getGuildBucket } = require("../../services/storage");

const getMemberWarningCount = (guildId, userId) => {
  const guildWarnings = getGuildBucket(botState.warnings, guildId);
  if (!guildWarnings[userId]) guildWarnings[userId] = 0;
  return guildWarnings[userId];
};

const setMemberWarningCount = (guildId, userId, value) => {
  const guildWarnings = getGuildBucket(botState.warnings, guildId);
  guildWarnings[userId] = value;
};

module.exports = { getMemberWarningCount, setMemberWarningCount };
