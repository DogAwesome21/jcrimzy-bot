"use strict";

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require("discord.js");
const { absenceDayQuestion, absenceReasonQuestion } = require("../../constants/index");

module.exports = {
  id: "absence:ticket",
  matches: (interaction) => interaction.isButton() && interaction.customId === "absence:ticket",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Absence tickets can only be opened in the server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const modal = new ModalBuilder()
      .setCustomId("absence:ticket:submit")
      .setTitle("Absence Ticket");

    const dayInput = new TextInputBuilder()
      .setCustomId("absence:day")
      .setLabel(absenceDayQuestion)
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(120)
      .setPlaceholder("Example: Day 2 (Saturday)");

    const whyInput = new TextInputBuilder()
      .setCustomId("absence:why")
      .setLabel(absenceReasonQuestion)
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000)
      .setPlaceholder("Please provide details for your absence.");

    modal.addComponents(
      new ActionRowBuilder().addComponents(dayInput),
      new ActionRowBuilder().addComponents(whyInput)
    );
    await interaction.showModal(modal);
    return;
  }
};
