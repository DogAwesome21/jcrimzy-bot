"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");

const imageOf = (sticker) => (sticker.format === 3 ? undefined : sticker.url);

module.exports = {
  name: "stickerDelete",
  once: false,
  async execute(client, sticker) {
    const found = await findAuditExecutor(sticker.guild, {
      types: AuditLogEvent.StickerDelete,
      targetId: sticker.id
    });
    await sendActionLog({
      guild: sticker.guild,
      type: "delete",
      executor: found && found.executor,
      title: "Sticker Deleted",
      description: `Sticker **${sticker.name}** was deleted.`,
      thumbnail: imageOf(sticker),
      fields: [
        { name: "Name", value: sticker.name, inline: true },
        { name: "Related emoji", value: sticker.tags || "None", inline: true },
        { name: "Sticker ID", value: fmt.code(sticker.id), inline: true },
        ...(sticker.description ? [{ name: "Description", value: sticker.description }] : [])
      ]
    });
  }
};
