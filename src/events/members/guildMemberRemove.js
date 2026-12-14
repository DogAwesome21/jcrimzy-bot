"use strict";

const { recordAuditCase } = require("../../features/moderation/cases");
const { closeTicket } = require("../../features/tickets/tickets");
const { sendActionLog } = require("../../services/actionLog");
const fmt = require("../../services/logFormat");
const { saveTicketState, ticketState } = require("../../services/storage");
const { findAuditExecutor } = require("../../services/auditLog");
const websiteApi = require("../../services/websiteApi");
const { AuditLogEvent } = require("discord.js");

module.exports = {
  name: "guildMemberRemove",
  once: false,
  async execute(client, member) {
    const kick = await findAuditExecutor(member.guild, {
      types: AuditLogEvent.MemberKick,
      targetId: member.id,
      maxAgeMs: 10000
    });
    if (kick) recordAuditCase({ type: "kick", user: member.user, found: kick, botId: client.user.id });

    if (websiteApi.isConfigured()) {
      websiteApi.syncRoles(member.id, [], false).catch((error) => {
        if (error && error.status === 404) return;
        console.warn(`[website-sync] Leave role sync skipped for ${member.id}: ${error.message}`);
      });
    }
    await sendActionLog({
      guild: member.guild,
      type: "leave",
      executor: kick ? kick.executor : member.user,
      title: kick ? "Member Kicked" : "Member Left",
      description: kick
        ? `${member.user.tag} was kicked from the server.`
        : `${member.user.tag} left the server.`,
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: "Member", value: `${member.user} \`${member.id}\``, inline: true },
        ...(member.joinedTimestamp
          ? [{ name: "Joined", value: fmt.relativeTime(member.joinedTimestamp), inline: true }]
          : []),
        ...(member.partial
          ? []
          : [
              {
                name: "Roles",
                value:
                  member.roles.cache
                    .filter((role) => role.id !== member.guild.id)
                    .map((role) => `<@&${role.id}>`)
                    .join(" ") || "None"
              }
            ]),
        ...(kick ? [fmt.reasonField(kick.reason)] : [])
      ]
    });

    try {
      const tickets = ticketState.tickets || {};
      const userTickets = Object.entries(tickets).filter(
        ([, ticket]) => ticket.openedBy === member.id
      );
      if (!userTickets.length) return;

      for (const [channelId] of userTickets) {
        const ticketChannel = await member.guild.channels.fetch(channelId).catch(() => null);
        if (!ticketChannel) {
          delete ticketState.tickets[channelId];
          continue;
        }

        await closeTicket(
          ticketChannel,
          "Ticket automatically closed because the ticket owner left the server.",
          "Auto-closed — user left the server"
        );
      }

      saveTicketState(ticketState);
    } catch (error) {
      console.error(`Failed to auto-close tickets for ${member.user.tag}:`, error);
    }
  }
};
