"use strict";

const { PermissionFlagsBits, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const {
  collectSheetAppTargets,
  createManualReviewEmbed,
  createSheetAppJob,
  createSheetAppPreviewEmbed,
  createSheetAppSummaryPayload,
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
  .addRoleOption((option) =>
    option
      .setName("role")
      .setDescription("Role to assign for Accepted, or remove if held for Denied")
      .setRequired(true)
  )
  .addStringOption((option) =>
    option
      .setName("message")
      .setDescription("Exact DM message to send")
      .setRequired(true)
      .setMaxLength(2000)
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
      .setDescription("Skip already notified or role-holding members (defaults to true)")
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
    const role = interaction.options.getRole("role", true);
    const message = interaction.options.getString("message", true);
    const amount = interaction.options.getInteger("amount");
    const skipExistingOption = interaction.options.getBoolean("skip-existing");
    const skipExisting = skipExistingOption === null ? true : skipExistingOption;
    const dryRun = interaction.options.getBoolean("dry-run") || false;

    const isAccepted = status === "accepted";
    const effectiveRoleId = role.id;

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
        content: isAccepted
          ? "That role cannot be assigned manually."
          : "That role cannot be managed manually.",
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
      sheetKey: parsed.sheetKey,
      status,
      roleId: effectiveRoleId,
      cacheRoleId: role.id,
      skipExisting,
      amount
    });

    const job = createSheetAppJob({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      createdById: interaction.user.id,
      sheetKey: parsed.sheetKey,
      roleId: effectiveRoleId,
      cacheRoleId: role.id,
      message,
      status,
      amount,
      skipExisting,
      targets: summary.targets,
      summary,
      stats: parsed.stats
    });

    const manualReviewEmbed = createManualReviewEmbed(
      [...parsed.manualReview, ...summary.manualReview],
      status
    );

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
                  value: `<@&${effectiveRoleId}>`,
                  inline: true
                },
                { name: "Matched In Sheet", value: `${summary.matchedCount}`, inline: true },
                { name: "Already Notified", value: `${summary.alreadyNotified}`, inline: true },
                {
                  name: isAccepted ? "Already Had Role" : "Has Role To Remove",
                  value: `${isAccepted ? summary.alreadyHasRole : summary.hasRoleToRemove}`,
                  inline: true
                },
                { name: "Not In Server / Bots", value: `${summary.notInServer} / ${summary.bots}`, inline: true },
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

    await interaction.editReply(createSheetAppSummaryPayload(job));
    await sendManualReviewNotice(interaction, manualReviewEmbed);
  }
};
