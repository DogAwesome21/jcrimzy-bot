"use strict";

const { fetchGuildInvitesToCache } = require("../../features/invites/invites");
const { sendActionLog } = require("../../services/actionLog");
const fmt = require("../../services/logFormat");

module.exports = {
  name: "inviteCreate",
  once: false,
  async execute(client, invite) {
    await fetchGuildInvitesToCache(invite.guild);
    await sendActionLog({
      guild: invite.guild,
      type: "create",
      executor: invite.inviter,
      title: "Invite Created",
      description: `Invite ${fmt.code(invite.code)} was created.`,
      fields: [
        { name: "Code", value: fmt.code(invite.code), inline: true },
        { name: "Channel", value: `${invite.channel || "Unknown"}`, inline: true },
        {
          name: "Inviter",
          value: invite.inviter ? `<@${invite.inviter.id}>` : "Unknown",
          inline: true
        },
        {
          name: "Max uses",
          value: invite.maxUses ? String(invite.maxUses) : "Unlimited",
          inline: true
        },
        {
          name: "Expires",
          value: invite.expiresTimestamp ? fmt.fullTime(invite.expiresTimestamp) : "Never",
          inline: true
        },
        { name: "Temporary membership", value: invite.temporary ? "Yes" : "No", inline: true }
      ]
    });
  }
};
