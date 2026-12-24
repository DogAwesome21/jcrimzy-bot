"use strict";

const { PermissionFlagsBits, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const {
  consumeSheetAppJob,
  createSheetAppListPayload,
  createSheetAppPreviewEmbed,
  createSheetAppSummaryPayload,
  getSheetAppJob,
  removeTargetsFromJob,
  runSheetAppJob
} = require("../../features/applications/sheetApplications");
const { memberHasRole } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");

module.exports = {
  id: "sheetapps:",
  matches: (interaction) =>
    (interaction.isButton() || interaction.isStringSelectMenu()) &&
    interaction.customId.startsWith("sheetapps:"),
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!memberHasRole(interaction, config.ownerRoleId)) {
      await interaction.reply({
        content: "Only users with the owner role can use these application sheet controls.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const [, action, jobId, extra] = interaction.customId.split(":");

    if (["list", "summary", "remove"].includes(action)) {
      const job = getSheetAppJob(jobId);
      if (!job) {
        await interaction.reply({
          content: "That application sheet confirmation expired or was already handled.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (action === "summary") {
        await interaction.update(createSheetAppSummaryPayload(job));
        return;
      }

      if (action === "list") {
        const page = Number.parseInt(extra, 10) || 0;
        await interaction.update(createSheetAppListPayload(job, page));
        return;
      }

      if (action === "remove" && interaction.isStringSelectMenu()) {
        const page = Number.parseInt(extra, 10) || 0;
        const removedCount = removeTargetsFromJob(job, interaction.values);
        await interaction.update(
          createSheetAppListPayload(job, page, {
            notice: `Removed **${removedCount}** applicant${removedCount === 1 ? "" : "s"} from this DM list.`
          })
        );
        return;
      }
    }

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
        content: null,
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

    if (!job.targets.length) {
      await interaction.update({
        content: null,
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "No Applicants Left",
            description: "All applicants were removed from the list before confirming.",
            color: COLORS.warning,
            thumbnail: config.rulesThumbnailUrl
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
          content: null,
          embeds: [
            createCoolEmbed({
              user: interaction.user,
              title: job.status === "accepted" ? "Cannot Assign Role" : "Cannot Remove Role",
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
        content: null,
        embeds: [createSheetAppPreviewEmbed(job, { started: true })],
        components: []
      })
    );

    runSheetAppJob(job, interaction.channel, interaction.user.id).catch((error) => {
      console.error("/checkapps run failed:", error);
    });
  }
};
