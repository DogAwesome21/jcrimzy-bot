"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

const describeChange = (label, before, after) => ({
  name: label,
  value: `${before} → ${after}`,
  inline: true
});

module.exports = {
  name: "roleUpdate",
  once: false,
  async execute(client, oldRole, newRole) {
    const fields = [];
    if (oldRole.name !== newRole.name)
      fields.push(describeChange("Name", oldRole.name, newRole.name));
    if (oldRole.hexColor !== newRole.hexColor) {
      fields.push(describeChange("Colour", oldRole.hexColor, newRole.hexColor));
    }
    if (oldRole.hoist !== newRole.hoist)
      fields.push(describeChange("Hoisted", oldRole.hoist, newRole.hoist));
    if (oldRole.mentionable !== newRole.mentionable) {
      fields.push(describeChange("Mentionable", oldRole.mentionable, newRole.mentionable));
    }
    if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) {
      const added = newRole.permissions.missing(oldRole.permissions);
      const removed = oldRole.permissions.missing(newRole.permissions);
      fields.push({
        name: "Permissions",
        value: [
          added.length ? `**Added:** ${added.join(", ")}` : null,
          removed.length ? `**Removed:** ${removed.join(", ")}` : null
        ]
          .filter(Boolean)
          .join("\n"),
        inline: false
      });
    }
    if (oldRole.position !== newRole.position) {
      fields.push(describeChange("Position", oldRole.position, newRole.position));
    }
    if (!fields.length) return;

    const found = await findAuditExecutor(newRole.guild, {
      types: AuditLogEvent.RoleUpdate,
      targetId: newRole.id
    });
    await sendActionLog({
      guild: newRole.guild,
      type: "update",
      title: "Role Updated",
      description: `${newRole} was updated.`,
      executor: found && found.executor,
      fields
    });
  }
};
