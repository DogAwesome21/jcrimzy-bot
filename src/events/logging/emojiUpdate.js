"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "emojiUpdate",
  once: false,
  async execute(client, oldEmoji, newEmoji) {
    const found = await findAuditExecutor(newEmoji.guild, {
      types: AuditLogEvent.EmojiUpdate,
      targetId: newEmoji.id
    });
    await sendActionLog({
      guild: newEmoji.guild,
      type: "update",
      title: "Emoji Updated",
      description: `Emoji renamed from \`${oldEmoji.name}\` to \`${newEmoji.name}\`.`,
      thumbnail: newEmoji.imageURL(),
      executor: found && found.executor,
      fields: [
        { name: "Before", value: oldEmoji.name, inline: true },
        { name: "After", value: newEmoji.name, inline: true }
      ]
    });
  }
};
