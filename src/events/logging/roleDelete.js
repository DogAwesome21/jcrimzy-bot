"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "roleDelete",
  once: false,
  async execute(client, role) {
    const found = await findAuditExecutor(role.guild, {
      types: AuditLogEvent.RoleDelete,
      targetId: role.id
    });
    await sendActionLog({
      guild: role.guild,
      type: "delete",
      title: "Role Deleted",
      description: `Role **${role.name}** was deleted.`,
      executor: found && found.executor,
      fields: [
        { name: "Name", value: role.name, inline: true },
        { name: "Colour", value: role.hexColor, inline: true },
        { name: "Role ID", value: `\`${role.id}\``, inline: true }
      ]
    });
  }
};
