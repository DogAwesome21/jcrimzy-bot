"use strict";

const { botState, getGuildBucket } = require("../../services/storage");

const getReactionRoleStore = (guildId) => {
  const guildStore = getGuildBucket(botState.reactionRoles, guildId);
  return guildStore;
};

const getChannelMap = () => {
  if (!botState.reactionRoleChannels || typeof botState.reactionRoleChannels !== "object") {
    botState.reactionRoleChannels = {};
  }
  return botState.reactionRoleChannels;
};

const rememberReactionRoleChannel = (messageId, channelId) => {
  if (messageId && channelId) getChannelMap()[messageId] = channelId;
};

const forgetReactionRoleMessage = (guildId, messageId) => {
  const store = getReactionRoleStore(guildId);
  const map = getChannelMap();
  const changed = Boolean(store[messageId]) || Boolean(map[messageId]);
  delete store[messageId];
  delete map[messageId];
  return changed;
};

const removeReactionRolesWhere = (guildId, shouldRemove) => {
  const store = getReactionRoleStore(guildId);
  let removed = 0;
  for (const [messageId, messageStore] of Object.entries(store)) {
    for (const [emojiKey, rule] of Object.entries(messageStore || {})) {
      if (shouldRemove(rule, emojiKey)) {
        delete messageStore[emojiKey];
        removed += 1;
      }
    }
    if (!Object.keys(messageStore || {}).length) forgetReactionRoleMessage(guildId, messageId);
  }
  return removed;
};

const forgetReactionRoleChannel = (guildId, channelId) => {
  let removed = 0;
  for (const [messageId, mappedChannelId] of Object.entries(getChannelMap())) {
    if (mappedChannelId === channelId && forgetReactionRoleMessage(guildId, messageId)) removed += 1;
  }
  return removed;
};

module.exports = {
  getReactionRoleStore,
  getChannelMap,
  rememberReactionRoleChannel,
  forgetReactionRoleMessage,
  removeReactionRolesWhere,
  forgetReactionRoleChannel
};
