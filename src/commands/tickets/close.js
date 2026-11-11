"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { closeTicket } = require("../../features/tickets/tickets");
const { ticketState } = require("../../services/storage");
const { canHandleTicket } = require("../../features/tickets/ticketRoles");

const data = new SlashCommandBuilder()
  .setName("close")
  .setDescription("Close the current ticket")
  .addStringOption((option) =>
    option.setName("reason").setDescription("Reason for closing the ticket").setRequired(true)
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!canHandleTicket(interaction)) {
      await interaction.reply({
        content: "Only the staff team can close tickets.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const ticketMeta = ticketState.tickets[interaction.channelId];
    if (!ticketMeta) {
      await interaction.reply({
        content: "This channel is not an active ticket.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const reason = interaction.options.getString("reason", true).trim();
    if (!reason) {
      await interaction.reply({
        content: "You must provide a reason for closing the ticket.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.reply({
      content: "Ticket logged and closing now.",
      flags: MessageFlags.Ephemeral
    });

    try {
      await closeTicket(interaction.channel, reason, `<@${interaction.user.id}>`);
    } catch (error) {
      console.error("Failed to close ticket with /close:", error);
    }
    return;
  }
};
