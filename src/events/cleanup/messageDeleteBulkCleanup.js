"use strict";

const config = require("../../config");
const { botState, saveBotState } = require("../../services/storage");
const { forgetReactionRoleMessage } = require("../../features/reactionRoles/reactionRoles");

module.exports = {
  name: "messageDeleteBulk",
  once: false,
  async execute(client, messages, channel) {
    if (!config.dataCleanupEnabled) return;
    const guildId = (channel && channel.guildId) || (messages.first() && messages.first().guildId);
    if (!guildId) return;

    let changed = false;
    for (const id of messages.keys()) {
      if (forgetReactionRoleMessage(guildId, id)) changed = true;
    }
    if (changed) saveBotState(botState);
  }
};
