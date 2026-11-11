"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");

const imageOf = (sticker) => (sticker.format === 3 ? undefined : sticker.url);

module.exports = {
  name: "stickerCreate",
  once: false,
  async execute(client, sticker) {
    const found = await findAuditExecutor(sticker.guild, {
      types: AuditLogEvent.StickerCreate,
      targetId: sticker.id
    });
    await sendActionLog({
      guild: sticker.guild,
      type: "create",
      executor: found && found.executor,
      title: "Sticker Created",
      description: `Sticker **${sticker.name}** was created.`,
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
