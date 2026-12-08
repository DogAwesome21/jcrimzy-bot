"use strict";

const { PermissionFlagsBits, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const {
  consumeSheetAppJob,
  createSheetAppPreviewEmbed,
  runSheetAppJob
} = require("../../features/applications/sheetApplications");
const { memberHasRole } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");

module.exports = {
  id: "sheetapps:",
  matches: (interaction) => interaction.isButton() && interaction.customId.startsWith("sheetapps:"),
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!memberHasRole(interaction, config.ownerRoleId)) {
      await interaction.reply({
        content: "Only users with the owner role can use these application sheet buttons.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const [, action, jobId] = interaction.customId.split(":");
    const job = consumeSheetAppJob(jobId);

    if (!job || !["confirm", "cancel"].includes(action)) {
      await interaction.reply({
        content: "That application sheet confirmation expired or was already handled.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (action === "cancel") {
      await interaction.update({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "Sheet Applications Cancelled",
            description: "No roles were assigned and no DMs were sent.",
            color: COLORS.warning,
            thumbnail: config.rulesThumbnailUrl,
            fields: [{ name: "Cancelled By", value: `<@${interaction.user.id}>`, inline: true }]
          })
        ],
        components: []
      });
      return;
    }

    if (job.roleId) {
      const botMember = interaction.guild.members.me || (await interaction.guild.members.fetchMe());
      const role = interaction.guild.roles.cache.get(job.roleId);
      if (
        !botMember.permissions.has(PermissionFlagsBits.ManageRoles) ||
        !role ||
        role.managed ||
        role.id === interaction.guild.roles.everyone.id ||
        botMember.roles.highest.comparePositionTo(role) <= 0
      ) {
        await interaction.update({
          embeds: [
            createCoolEmbed({
              user: interaction.user,
              title: "Cannot Assign Role",
              description:
                "Check that I still have Manage Roles and that my highest role is above the target role.",
              color: COLORS.danger,
              thumbnail: config.rulesThumbnailUrl
            })
          ],
          components: []
        });
        return;
      }
    }

    await interaction.update(
      withBrandAssets({
        embeds: [createSheetAppPreviewEmbed(job, { started: true })],
        components: []
      })
    );

    runSheetAppJob(job, interaction.channel, interaction.user.id).catch((error) => {
      console.error("/checkapps run failed:", error);
    });
  }
};
