"use strict";

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require("discord.js");
const config = require("../../config/index");

module.exports = {
  id: "select ticket:create",
  matches: (interaction) =>
    interaction.isStringSelectMenu() && interaction.customId === "ticket:create",
  async execute(interaction) {
    const selectedType = interaction.values[0];
    const selectedConfig = config.ticketTypeConfig[selectedType];

    if (!selectedConfig) {
      await interaction.reply({
        content: "Unknown ticket type selected.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const modal = new ModalBuilder()
      .setCustomId(`ticket:modal:${selectedType}`)
      .setTitle(`${selectedConfig.label} Ticket`);

    const reasonInput = new TextInputBuilder()
      .setCustomId("ticket:reason")
      .setLabel(selectedConfig.reasonPrompt)
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000)
      .setPlaceholder("Please provide as much detail as possible.");

    modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
    await interaction.showModal(modal);
    return;
  }
};
