"use strict";

const config = require("../../config");
const { botState, saveBotState } = require("../../services/storage");
const { removeReactionRolesWhere } = require("../../features/reactionRoles/reactionRoles");

module.exports = {
  name: "emojiDelete",
  once: false,
  async execute(client, emoji) {
    if (!config.dataCleanupEnabled) return;
    const key = `id:${emoji.id}`;
    if (removeReactionRolesWhere(emoji.guild.id, (rule, emojiKey) => emojiKey === key) > 0) {
      saveBotState(botState);
    }
  }
};
