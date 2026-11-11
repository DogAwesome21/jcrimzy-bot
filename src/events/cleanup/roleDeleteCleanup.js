"use strict";

const config = require("../../config");
const { botState, saveBotState } = require("../../services/storage");
const { removeReactionRolesWhere } = require("../../features/reactionRoles/reactionRoles");

module.exports = {
  name: "roleDelete",
  once: false,
  async execute(client, role) {
    if (!config.dataCleanupEnabled) return;
    if (removeReactionRolesWhere(role.guild.id, (rule) => rule.roleId === role.id) > 0) {
      saveBotState(botState);
    }
  }
};
