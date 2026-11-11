"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "emojiCreate",
  once: false,
  async execute(client, emoji) {
    const found = await findAuditExecutor(emoji.guild, {
      types: AuditLogEvent.EmojiCreate,
      targetId: emoji.id
    });
    await sendActionLog({
      guild: emoji.guild,
      type: "create",
      title: "Emoji Created",
      description: `${emoji} \`:${emoji.name}:\` was created.`,
      thumbnail: emoji.imageURL(),
      executor: found && found.executor,
      fields: [
        { name: "Name", value: emoji.name, inline: true },
        { name: "Emoji ID", value: `\`${emoji.id}\``, inline: true }
      ]
    });
  }
};
