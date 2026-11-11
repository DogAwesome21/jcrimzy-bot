"use strict";

const { MessageFlags } = require("discord.js");
const { closeTicket, pendingCloseReasons } = require("../../features/tickets/tickets");
const { canHandleTicket } = require("../../features/tickets/ticketRoles");

module.exports = {
  id: "ticket:close-confirm",
  matches: (interaction) =>
    interaction.isButton() && interaction.customId === "ticket:close-confirm",
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!canHandleTicket(interaction)) {
      await interaction.reply({
        content: "Only the staff team can confirm ticket closure.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const pendingClose = pendingCloseReasons.get(interaction.channelId);
    const closeReason = pendingClose?.reason || "No reason provided";

    try {
      pendingCloseReasons.delete(interaction.channelId);
      await closeTicket(interaction.channel, closeReason, `<@${interaction.user.id}>`);
    } catch (error) {
      console.error("Failed to close ticket:", error);
      await interaction.editReply({ content: "Failed to close the ticket." });
    }
  }
};
