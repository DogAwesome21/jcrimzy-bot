"use strict";

const { PermissionFlagsBits, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const {
  collectSheetAppTargets,
  createSheetAppConfirmRow,
  createSheetAppJob,
  createSheetAppPreviewEmbed,
  fetchSheetApplications,
  storeSheetAppJob
} = require("../../features/applications/sheetApplications");
const { createCoolEmbed } = require("../../utils/embeds");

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
  .addRoleOption((option) =>
    option
      .setName("role")
      .setDescription("Role to assign to matching applicants")
      .setRequired(true)
  )
  .addStringOption((option) =>
    option
      .setName("message")
      .setDescription("DM message to send (supports {user}, {discord}, {minecraft})")
      .setRequired(true)
      .setMaxLength(3000)
  )
  .addStringOption((option) =>
    option
      .setName("status")
      .setDescription("Which sheet decision to process (defaults to Accepted)")
      .setRequired(false)
      .addChoices(
        { name: "Accepted", value: "accepted" },
        { name: "Denied", value: "denied" }
      )
  )
  .addStringOption((option) =>
    option
      .setName("title")
      .setDescription("Optional DM embed title")
      .setRequired(false)
      .setMaxLength(256)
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
    const role = interaction.options.getRole("role", true);
    const message = interaction.options.getString("message", true);
    const status = interaction.options.getString("status") || "accepted";
    const title = interaction.options.getString("title");
    const skipExistingOption = interaction.options.getBoolean("skip-existing");
    const skipExisting = skipExistingOption === null ? true : skipExistingOption;
    const dryRun = interaction.options.getBoolean("dry-run") || false;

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
      roleId: role.id,
      skipExisting
    });

    const job = createSheetAppJob({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      createdById: interaction.user.id,
      roleId: role.id,
      message,
      title,
      status,
      skipExisting,
      targets: summary.targets,
      summary,
      stats: parsed.stats
    });

    if (!summary.targets.length) {
      const statusLabel = status === "accepted" ? "Accepted" : "Denied";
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
                { name: "Role", value: `<@&${role.id}>`, inline: true },
                { name: "Matched In Sheet", value: `${summary.matchedCount}`, inline: true },
                { name: "Already Had Role", value: `${summary.alreadyHasRole}`, inline: true },
                { name: "Not In Server", value: `${summary.notInServer}`, inline: true },
                { name: "Bots Skipped", value: `${summary.bots}`, inline: true },
                {
                  name: "Sheet Breakdown",
                  value: `Rows: ${parsed.stats.totalRows} | Accepted: ${parsed.stats.acceptedCount} | Denied: ${parsed.stats.deniedCount} | Pending: ${parsed.stats.pending} | Conflict: ${parsed.stats.conflicting} | Invalid ID: ${parsed.stats.invalidId}`,
                  inline: false
                }
              ]
            })
          ]
        })
      );
      return;
    }

    if (dryRun) {
      await interaction.editReply(
        withBrandAssets({
          embeds: [createSheetAppPreviewEmbed(job, { dryRun: true })]
        })
      );
      return;
    }

    storeSheetAppJob(job);

    await interaction.editReply(
      withBrandAssets({
        embeds: [createSheetAppPreviewEmbed(job)],
        components: [createSheetAppConfirmRow(job.id)]
      })
    );
  }
};
