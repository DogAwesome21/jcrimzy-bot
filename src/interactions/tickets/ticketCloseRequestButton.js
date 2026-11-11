"use strict";

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require("discord.js");

module.exports = {
  id: "ticket:close-request",
  matches: (interaction) =>
    interaction.isButton() && interaction.customId === "ticket:close-request",
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    try {
      const closeReasonModal = new ModalBuilder()
        .setCustomId("ticket:close-reason-modal")
        .setTitle("Close Ticket");

      const reasonInput = new TextInputBuilder()
        .setCustomId("ticket:close-reason")
        .setLabel("Why are you closing this ticket?")
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder("Enter the reason for closing this ticket...")
        .setRequired(true)
        .setMaxLength(1000);

      closeReasonModal.addComponents(new ActionRowBuilder().addComponents(reasonInput));

      await interaction.showModal(closeReasonModal);
    } catch (error) {
      console.error("[Ticket] Failed to show close reason modal:", error);
      if (!interaction.replied && !interaction.deferred) {
        await interaction
          .reply({
            content: "Something went wrong while opening the close reason form.",
            flags: MessageFlags.Ephemeral
          })
          .catch(() => {});
      }
    }
    return;
  }
};
