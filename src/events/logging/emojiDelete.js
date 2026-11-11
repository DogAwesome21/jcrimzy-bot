"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "emojiDelete",
  once: false,
  async execute(client, emoji) {
    const found = await findAuditExecutor(emoji.guild, {
      types: AuditLogEvent.EmojiDelete,
      targetId: emoji.id
    });
    await sendActionLog({
      guild: emoji.guild,
      type: "delete",
      title: "Emoji Deleted",
      description: `\`:${emoji.name}:\` was deleted.`,
      thumbnail: emoji.imageURL(),
      executor: found && found.executor,
      fields: [
        { name: "Name", value: emoji.name, inline: true },
        { name: "Emoji ID", value: `\`${emoji.id}\``, inline: true }
      ]
    });
  }
};
