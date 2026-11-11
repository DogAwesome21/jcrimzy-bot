"use strict";

const { botState, getGuildBucket, saveBotState } = require("../../services/storage");

const inviteCache = new Map();

const getInviteCount = (guildId, userId) => {
  const guildInvites = getGuildBucket(botState.invites, guildId);
  if (!guildInvites[userId]) guildInvites[userId] = 0;
  return guildInvites[userId];
};

const addInviteCount = (guildId, userId, amount = 1) => {
  const guildInvites = getGuildBucket(botState.invites, guildId);
  if (!guildInvites[userId]) guildInvites[userId] = 0;
  guildInvites[userId] += amount;
  saveBotState(botState);
};

const fetchGuildInvitesToCache = async (guild) => {
  try {
    const invites = await guild.invites.fetch();
    const snapshot = new Map();
    invites.forEach((invite) => {
      snapshot.set(invite.code, invite.uses || 0);
    });
    inviteCache.set(guild.id, snapshot);
  } catch (error) {
    console.error(`Failed to cache invites for guild ${guild.id}:`, error.message);
  }
};

const getSortedInviteEntries = (guildId) => {
  const guildInvites = getGuildBucket(botState.invites, guildId);
  return Object.entries(guildInvites)
    .sort(([, a], [, b]) => (b || 0) - (a || 0))
    .map(([userId, count]) => ({ userId, count: count || 0 }));
};

module.exports = {
  inviteCache,
  getInviteCount,
  addInviteCount,
  fetchGuildInvitesToCache,
  getSortedInviteEntries
};
