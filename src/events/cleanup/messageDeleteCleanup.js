"use strict";

const config = require("../../config");
const { botState, saveBotState } = require("../../services/storage");
const { forgetReactionRoleMessage } = require("../../features/reactionRoles/reactionRoles");

module.exports = {
  name: "messageDelete",
  once: false,
  async execute(client, message) {
    if (!config.dataCleanupEnabled || !message.guildId) return;
    if (forgetReactionRoleMessage(message.guildId, message.id)) saveBotState(botState);
  }
};
