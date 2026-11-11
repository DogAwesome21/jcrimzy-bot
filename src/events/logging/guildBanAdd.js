"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { recordAuditCase } = require("../../features/moderation/cases");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "guildBanAdd",
  once: false,
  async execute(client, ban) {

    if (ban.partial) ban = await ban.fetch().catch(() => ban);
    const found = await findAuditExecutor(ban.guild, {
      types: AuditLogEvent.MemberBanAdd,
      targetId: ban.user.id
    });
    recordAuditCase({
      type: "ban",
      user: ban.user,
      found,
      reason: ban.reason,
      botId: client.user.id
    });
    await sendActionLog({
      guild: ban.guild,
      type: "ban",
      title: "Member Banned",
      description: `${ban.user} (${ban.user.tag}) was banned.`,
      thumbnail: ban.user.displayAvatarURL({ size: 256 }),
      executor: found && found.executor,
      fields: [
        { name: "Member", value: `${ban.user} \`${ban.user.id}\``, inline: true },
        {
          name: "Reason",
          value: ban.reason || (found && found.reason) || "No reason recorded",
          inline: true
        }
      ]
    });
  }
};
