"use strict";

const { fetchGuildInvitesToCache } = require("../../features/invites/invites");
const { sendActionLog } = require("../../services/actionLog");
const fmt = require("../../services/logFormat");
const { AuditLogEvent } = require("discord.js");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "inviteDelete",
  once: false,
  async execute(client, invite) {
    await fetchGuildInvitesToCache(invite.guild);
    const found = await findAuditExecutor(invite.guild, {
      types: AuditLogEvent.InviteDelete,
      maxAgeMs: 10000
    });
    await sendActionLog({
      guild: invite.guild,
      type: "delete",
      executor: found && found.executor,
      title: "Invite Deleted",
      description: `Invite ${fmt.code(invite.code)} was deleted.`,
      fields: [
        { name: "Code", value: fmt.code(invite.code), inline: true },
        { name: "Channel", value: `${invite.channel || "Unknown"}`, inline: true },
        {
          name: "Uses",
          value:
            invite.uses === null || invite.uses === undefined ? "Unknown" : String(invite.uses),
          inline: true
        },
        ...(invite.inviter
          ? [{ name: "Inviter", value: `<@${invite.inviter.id}>`, inline: true }]
          : [])
      ]
    });
  }
};
