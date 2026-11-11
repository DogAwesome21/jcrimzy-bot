"use strict";

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require("discord.js");
const config = require("../../config/index");
const { memberHasRole } = require("../../utils/discord");

module.exports = {
  id: "absence:review:",
  matches: (interaction) =>
    interaction.isButton() && interaction.customId.startsWith("absence:review:"),
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!memberHasRole(interaction, config.managerRoleId)) {
      await interaction.reply({
        content: "Only users with the Manager role can review absence tickets.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const parts = interaction.customId.split(":");
    const action = parts[2];
    const applicantId = parts[3];
    if (!["accept", "reject"].includes(action) || !applicantId) {
      await interaction.reply({
        content: "Invalid absence review action.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const modal = new ModalBuilder()
      .setCustomId(`absence:decision:${action}:${applicantId}:${interaction.message.id}`)
      .setTitle(action === "accept" ? "Accept Absence Request" : "Reject Absence Request");

    const reasonInput = new TextInputBuilder()
      .setCustomId("absence:decision-reason")
      .setLabel(action === "accept" ? "Reason for acceptance" : "Reason for rejection")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000)
      .setPlaceholder("Write the review reason shown to the applicant.");

    modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
    await interaction.showModal(modal);
    return;
  }
};
