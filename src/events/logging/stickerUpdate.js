"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");

module.exports = {
  name: "stickerUpdate",
  once: false,
  async execute(client, oldSticker, newSticker) {
    const fields = [];
    const compare = (label, before, after) => {
      if ((before || "") !== (after || "")) {
        fields.push({ name: label, value: `${before || "None"} → ${after || "None"}` });
      }
    };
    compare("Name", oldSticker.name, newSticker.name);
    compare("Description", oldSticker.description, newSticker.description);
    compare("Related emoji", oldSticker.tags, newSticker.tags);
    if (!fields.length) return;

    const found = await findAuditExecutor(newSticker.guild, {
      types: AuditLogEvent.StickerUpdate,
      targetId: newSticker.id
    });
    await sendActionLog({
      guild: newSticker.guild,
      type: "update",
      executor: found && found.executor,
      title: "Sticker Updated",
      description: `Sticker **${newSticker.name}** was updated.`,
      thumbnail: newSticker.format === 3 ? undefined : newSticker.url,
      fields: [...fields, { name: "Sticker ID", value: fmt.code(newSticker.id), inline: true }]
    });
  }
};
