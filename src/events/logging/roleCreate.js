"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "roleCreate",
  once: false,
  async execute(client, role) {
    const found = await findAuditExecutor(role.guild, {
      types: AuditLogEvent.RoleCreate,
      targetId: role.id
    });
    await sendActionLog({
      guild: role.guild,
      type: "create",
      title: "Role Created",
      description: `${role} was created.`,
      executor: found && found.executor,
      fields: [
        { name: "Name", value: role.name, inline: true },
        { name: "Colour", value: role.hexColor, inline: true },
        { name: "Role ID", value: `\`${role.id}\``, inline: true }
      ]
    });
  }
};
