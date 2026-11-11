"use strict";

const { MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { absenceDayQuestion, absenceReasonQuestion } = require("../../constants/index");
const { createAbsenceReviewButtons } = require("../../features/applications/applications");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  id: "absence:ticket:submit",
  matches: (interaction) =>
    interaction.isModalSubmit() && interaction.customId === "absence:ticket:submit",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Absence tickets can only be submitted in the server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const dayValue = interaction.fields.getTextInputValue("absence:day");
    const whyValue = interaction.fields.getTextInputValue("absence:why");

    const reviewChannel = await interaction.guild.channels
      .fetch(config.absenceReviewChannelId)
      .catch(() => null);
    if (!reviewChannel || !reviewChannel.isTextBased()) {
      await interaction.editReply({
        content: `Absence review channel is not available (<#${config.absenceReviewChannelId}>).`
      });
      return;
    }

    const reviewEmbed = createCoolEmbed({
      title: "📝 New Absence Ticket",
      description: "A user submitted an absence request.",
      color: COLORS.brand,
      thumbnail: config.rulesThumbnailUrl,
      fields: [
        { name: "Applicant", value: `<@${interaction.user.id}>`, inline: true },
        { name: "User ID", value: interaction.user.id, inline: true },
        { name: "Submitted", value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true },
        { name: "Status", value: "Pending", inline: true },
        { name: absenceDayQuestion, value: dayValue, inline: false },
        { name: absenceReasonQuestion, value: whyValue, inline: false }
      ]
    }).setFooter({ text: "Jcrimzy Events Absence Review" });

    await reviewChannel.send(
      withBrandAssets({
        embeds: [reviewEmbed],
        components: [createAbsenceReviewButtons(interaction.user.id)]
      })
    );

    await interaction.editReply({ content: "Your absence ticket was submitted." });
    return;
  }
};
