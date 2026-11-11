"use strict";

const { AuditLogEvent, ChannelType } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "channelDelete",
  once: false,
  async execute(client, channel) {
    if (!channel.guild) return;
    const found = await findAuditExecutor(channel.guild, {
      types: AuditLogEvent.ChannelDelete,
      targetId: channel.id
    });
    await sendActionLog({
      guild: channel.guild,
      type: "delete",
      title: "Channel Deleted",
      description: `#${channel.name} was deleted.`,
      executor: found && found.executor,
      fields: [
        { name: "Name", value: channel.name, inline: true },
        { name: "Type", value: ChannelType[channel.type] || "Unknown", inline: true },
        { name: "Category", value: channel.parent ? channel.parent.name : "None", inline: true },
        { name: "Channel ID", value: `\`${channel.id}\``, inline: true }
      ]
    });
  }
};
