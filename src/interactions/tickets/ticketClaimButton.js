"use strict";

const { MessageFlags } = require("discord.js");
const { saveTicketState, ticketState } = require("../../services/storage");
const { canHandleTicket } = require("../../features/tickets/ticketRoles");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  id: "ticket:claim",
  matches: (interaction) => interaction.isButton() && interaction.customId === "ticket:claim",
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!canHandleTicket(interaction)) {
      await interaction.reply({
        content: "Only the staff team can claim tickets.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const ticketMeta = ticketState.tickets[interaction.channelId];
    if (ticketMeta && ticketMeta.claimedBy && ticketMeta.claimedBy !== interaction.user.id) {
      await interaction.reply({
        content: `This ticket is already claimed by <@${ticketMeta.claimedBy}>.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (ticketMeta) {
      ticketMeta.claimedBy = interaction.user.id;
      saveTicketState(ticketState);
    }

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "Ticket Claimed",
          description: `Claimed by: <@${interaction.user.id}>`,
          color: COLORS.brand
        })
      ]
    });
    return;
  }
};
