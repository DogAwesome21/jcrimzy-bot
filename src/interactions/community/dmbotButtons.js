"use strict";

const { MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const {
  consumeDmBotJob,
  createDmBotPreviewEmbed,
  getDmBotChunkTargetIds,
  runDmBotBroadcast
} = require("../../features/dmbot/dmbot");
const { memberHasRole } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  id: "dmbot:",
  matches: (interaction) => interaction.isButton() && interaction.customId.startsWith("dmbot:"),
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!memberHasRole(interaction, config.ownerRoleId)) {
      await interaction.reply({
        content: "Only users with the owner role can use these DM broadcast buttons.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const [, action, jobId] = interaction.customId.split(":");
    const job = consumeDmBotJob(jobId);

    if (!job || !["confirm", "cancel"].includes(action)) {
      await interaction.reply({
        content: "That DM broadcast confirmation expired or was already handled.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const targetIds = getDmBotChunkTargetIds(job);

    if (action === "cancel") {
      await interaction.update({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "DM Broadcast Cancelled",
            description: `Batch **${job.chunkIndex + 1}/${job.totalChunks}** was cancelled.`,
            color: COLORS.warning,
            thumbnail: config.rulesThumbnailUrl,
            fields: [{ name: "Cancelled By", value: `<@${interaction.user.id}>`, inline: true }]
          })
        ],
        components: []
      });
      return;
    }

    await interaction.update(
      withBrandAssets({
        embeds: [createDmBotPreviewEmbed(job, targetIds, { started: true })],
        components: []
      })
    );

    runDmBotBroadcast(job, interaction.channel, interaction.user.id).catch((error) => {
      console.error("/dmbot broadcast failed:", error);
    });
    return;
  }
};
