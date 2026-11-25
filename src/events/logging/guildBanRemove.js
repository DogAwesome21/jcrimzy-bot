"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { recordAuditCase } = require("../../features/moderation/cases");
const { findAuditExecutor } = require("../../services/auditLog");
const { alertUnban } = require("../../features/alerts/alerts");

module.exports = {
  name: "guildBanRemove",
  once: false,
  async execute(client, ban) {
    if (ban.partial) ban = await ban.fetch().catch(() => ban);
    const found = await findAuditExecutor(ban.guild, {
      types: AuditLogEvent.MemberBanRemove,
      targetId: ban.user.id
    });
    recordAuditCase({ type: "unban", user: ban.user, found, botId: client.user.id });
    alertUnban(ban.guild, ban.user, found);
    await sendActionLog({
      guild: ban.guild,
      type: "unban",
      title: "Member Unbanned",
      description: `${ban.user} (${ban.user.tag}) was unbanned.`,
      thumbnail: ban.user.displayAvatarURL({ size: 256 }),
      executor: found && found.executor,
      fields: [
        { name: "Member", value: `${ban.user} \`${ban.user.id}\``, inline: true },
        { name: "Reason", value: (found && found.reason) || "No reason recorded", inline: true }
      ]
    });
  }
};
