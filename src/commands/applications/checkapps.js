"use strict";

const { PermissionFlagsBits, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const {
  collectSheetAppTargets,
  createManualReviewEmbed,
  createSheetAppConfirmRow,
  createSheetAppJob,
  createSheetAppPreviewEmbed,
  fetchSheetApplications,
  storeSheetAppJob
} = require("../../features/applications/sheetApplications");
const { createCoolEmbed } = require("../../utils/embeds");

const sendManualReviewNotice = async (interaction, manualReviewEmbed) => {
  if (!manualReviewEmbed) return;
  await interaction
    .followUp(
      withBrandAssets({
        embeds: [manualReviewEmbed],
        flags: MessageFlags.Ephemeral
      })
    )
    .catch(() => null);
};

const data = new SlashCommandBuilder()
  .setName("checkapps")
  .setDescription("Check the applications Google Sheet, assign a role, and DM applicants.")
  .setDefaultMemberPermissions(null)
  .addStringOption((option) =>
    option
      .setName("sheet")
      .setDescription("Google Sheet link or ID")
      .setRequired(true)
      .setMaxLength(500)
  )
  .addStringOption((option) =>
    option
      .setName("status")
      .setDescription("Which sheet decision to process")
      .setRequired(true)
      .addChoices(
        { name: "Accepted", value: "accepted" },
        { name: "Denied", value: "denied" }
      )
  )
  .addStringOption((option) =>
    option
      .setName("message")
      .setDescription("Exact DM message to send")
      .setRequired(true)
      .setMaxLength(2000)
  )
  .addRoleOption((option) =>
    option
      .setName("role")
      .setDescription("Role to assign (required for Accepted; ignored for Denied)")
      .setRequired(false)
  )
  .addIntegerOption((option) =>
    option
      .setName("amount")
      .setDescription("Maximum number of applicants to process (defaults to all)")
      .setRequired(false)
      .setMinValue(1)
  )
  .addBooleanOption((option) =>
    option
      .setName("skip-existing")
      .setDescription("Skip members who already have the role (defaults to true)")
      .setRequired(false)
  )
  .addBooleanOption((option) =>
    option
      .setName("dry-run")
      .setDescription("Preview matching applicants without assigning roles or sending DMs")
      .setRequired(false)
  );

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const sheetInput = interaction.options.getString("sheet", true);
    const status = interaction.options.getString("status", true);
    const message = interaction.options.getString("message", true);
    const role = interaction.options.getRole("role");
    const amount = interaction.options.getInteger("amount");
    const skipExistingOption = interaction.options.getBoolean("skip-existing");
    const skipExisting = skipExistingOption === null ? true : skipExistingOption;
    const dryRun = interaction.options.getBoolean("dry-run") || false;

    const isAccepted = status === "accepted";
    const effectiveRoleId = isAccepted && role ? role.id : null;

    if (isAccepted) {
      if (!role) {
        await interaction.reply({
          content: "Please provide a **role** when processing **Accepted** applicants.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const botMember = interaction.guild.members.me || (await interaction.guild.members.fetchMe());
      if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        await interaction.reply({
          content: "I need the **Manage Roles** permission to run this command.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (role.managed || role.id === interaction.guild.roles.everyone.id) {
        await interaction.reply({
          content: "That role cannot be assigned manually.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (botMember.roles.highest.comparePositionTo(role) <= 0) {
        await interaction.reply({
          content: "That role is above (or equal to) my highest role. Move my role higher first.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }
    }

    await interaction.deferReply();

    let parsed;
    try {
      parsed = await fetchSheetApplications(sheetInput);
    } catch (error) {
      await interaction.editReply({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "Could Not Read Google Sheet",
            description: error.message || "Failed to load the Google Sheet.",
            color: COLORS.danger,
            thumbnail: config.rulesThumbnailUrl
          })
        ]
      });
      return;
    }

    const summary = await collectSheetAppTargets(interaction.guild, parsed.entries, {
      status,
      roleId: effectiveRoleId,
      skipExisting,
      amount
    });

    const job = createSheetAppJob({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      createdById: interaction.user.id,
      roleId: effectiveRoleId,
      message,
      status,
      amount,
      skipExisting,
      targets: summary.targets,
      summary,
      stats: parsed.stats
    });

    const manualReviewEmbed = createManualReviewEmbed(parsed.manualReview, status);

    if (!summary.targets.length) {
      const statusLabel = isAccepted ? "Accepted" : "Denied";
      await interaction.editReply(
        withBrandAssets({
          embeds: [
            createCoolEmbed({
              user: interaction.user,
              title: "No Applicants To Process",
              description: `No ${statusLabel.toLowerCase()} applicants need processing right now.`,
              color: COLORS.warning,
              thumbnail: config.rulesThumbnailUrl,
              fields: [
                { name: "Sheet Status", value: statusLabel, inline: true },
                {
                  name: "Role",
                  value: effectiveRoleId ? `<@&${effectiveRoleId}>` : "None (Denied — DM only)",
                  inline: true
                },
                { name: "Matched In Sheet", value: `${summary.matchedCount}`, inline: true },
                { name: "Already Had Role", value: `${summary.alreadyHasRole}`, inline: true },
                { name: "Not In Server", value: `${summary.notInServer}`, inline: true },
                { name: "Bots Skipped", value: `${summary.bots}`, inline: true },
                {
                  name: "Sheet Breakdown",
                  value: `Rows: ${parsed.stats.totalRows} | Accepted: ${parsed.stats.acceptedCount} | Denied: ${parsed.stats.deniedCount} | Pending: ${parsed.stats.pending} | Conflict: ${parsed.stats.conflicting} | Blank ID: ${parsed.stats.blankId} | Invalid ID: ${parsed.stats.invalidId}`,
                  inline: false
                }
              ]
            })
          ]
        })
      );
      await sendManualReviewNotice(interaction, manualReviewEmbed);
      return;
    }

    if (dryRun) {
      await interaction.editReply(
        withBrandAssets({
          embeds: [createSheetAppPreviewEmbed(job, { dryRun: true })]
        })
      );
      await sendManualReviewNotice(interaction, manualReviewEmbed);
      return;
    }

    storeSheetAppJob(job);

    await interaction.editReply(
      withBrandAssets({
        embeds: [createSheetAppPreviewEmbed(job)],
        components: [createSheetAppConfirmRow(job.id)]
      })
    );

    await sendManualReviewNotice(interaction, manualReviewEmbed);
  }
};
