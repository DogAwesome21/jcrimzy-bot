"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");

module.exports = {
  name: "threadDelete",
  once: false,
  async execute(client, thread) {
    if (!thread.guild) return;
    const found = await findAuditExecutor(thread.guild, {
      types: AuditLogEvent.ThreadDelete,
      targetId: thread.id
    });
    await sendActionLog({
      guild: thread.guild,
      type: "delete",
      executor: found && found.executor,
      title: "Thread Deleted",
      description: `The thread **${thread.name}** was deleted.`,
      fields: [
        { name: "Name", value: thread.name, inline: true },
        {
          name: "Parent channel",
          value: thread.parent ? `${thread.parent}` : "Unknown",
          inline: true
        },
        { name: "Thread ID", value: fmt.code(thread.id), inline: true }
      ]
    });
  }
};
