"use strict";

const { MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { absenceDayQuestion, absenceReasonQuestion } = require("../../constants/index");
const { getAbsenceFieldValue } = require("../../features/applications/applications");
const { memberHasRole } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  id: "absence:decision:",
  matches: (interaction) =>
    interaction.isModalSubmit() && interaction.customId.startsWith("absence:decision:"),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "This action can only be used inside the server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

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
    const requestMessageId = parts[4];
    if (!["accept", "reject"].includes(action) || !applicantId || !requestMessageId) {
      await interaction.reply({
        content: "Invalid absence review action.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const decisionReason = interaction.fields.getTextInputValue("absence:decision-reason");
    const accepted = action === "accept";

    const reviewChannel = await interaction.guild.channels
      .fetch(config.absenceReviewChannelId)
      .catch(() => null);
    const requestMessage =
      reviewChannel && reviewChannel.isTextBased()
        ? await reviewChannel.messages.fetch(requestMessageId).catch(() => null)
        : null;

    if (requestMessage && requestMessage.components.length === 0) {
      await interaction.editReply({ content: "This absence request was already reviewed." });
      return;
    }

    const sourceEmbed =
      requestMessage && requestMessage.embeds.length ? requestMessage.embeds[0] : null;
    const submittedValue = getAbsenceFieldValue(sourceEmbed, "Submitted");
    const dayValue = getAbsenceFieldValue(sourceEmbed, absenceDayQuestion);
    const whyValue = getAbsenceFieldValue(sourceEmbed, absenceReasonQuestion);

    let dmSent = false;
    const applicantUser = await interaction.client.users.fetch(applicantId).catch(() => null);
    if (applicantUser) {
      const decisionEmbed = createCoolEmbed({
        title: accepted ? "✅ Absence Request Accepted" : "❌ Absence Request Rejected",
        description: accepted
          ? "Your absence request was accepted."
          : "Your absence request was rejected.",
        color: accepted ? COLORS.success : COLORS.danger,
        thumbnail: config.rulesThumbnailUrl,
        fields: [
          { name: "Status", value: accepted ? "Accepted" : "Rejected", inline: true },
          { name: "Review Reason", value: decisionReason, inline: false },
          { name: absenceDayQuestion, value: dayValue, inline: false },
          { name: absenceReasonQuestion, value: whyValue, inline: false },
          { name: "Reviewed By", value: `<@${interaction.user.id}>`, inline: true }
        ]
      }).setFooter({ text: "Jcrimzy Events Absence Tickets" });

      dmSent = await applicantUser
        .send(
          withBrandAssets({
            embeds: [decisionEmbed]
          })
        )
        .then(() => true)
        .catch(() => false);
    }

    if (requestMessage) {
      const updatedReviewEmbed = createCoolEmbed({
        title: accepted ? "✅ Absence Ticket Accepted" : "❌ Absence Ticket Rejected",
        description: "This absence request has been reviewed.",
        color: accepted ? COLORS.success : COLORS.danger,
        thumbnail: config.rulesThumbnailUrl,
        fields: [
          { name: "Applicant", value: `<@${applicantId}>`, inline: true },
          { name: "User ID", value: applicantId, inline: true },
          { name: "Submitted", value: submittedValue, inline: true },
          { name: "Status", value: accepted ? "Accepted" : "Rejected", inline: true },
          { name: absenceDayQuestion, value: dayValue, inline: false },
          { name: absenceReasonQuestion, value: whyValue, inline: false },
          { name: "Review Reason", value: decisionReason, inline: false },
          { name: "Reviewed By", value: `<@${interaction.user.id}>`, inline: true }
        ]
      }).setFooter({ text: "Jcrimzy Events Absence Review" });

      await requestMessage
        .edit(withBrandAssets({ embeds: [updatedReviewEmbed], components: [] }, requestMessage))
        .catch(() => null);
    }

    await interaction.editReply({
      content: accepted
        ? `Request accepted.${dmSent ? " Applicant notified in DMs." : " Applicant could not be DMed."}`
        : `Request rejected.${dmSent ? " Applicant notified in DMs." : " Applicant could not be DMed."}`
    });
    return;
  }
};
