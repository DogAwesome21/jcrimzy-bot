"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  MessageFlags
} = require("discord.js");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const websiteApi = require("../../services/websiteApi");
const { publicSiteUrl } = require("../../services/webSync/notifications");
const { createCoolEmbed } = require("../../utils/embeds");
const { truncateForEmbed } = require("../../utils/text");

const STATUS_CHOICES = [
  { name: "Pending", value: "pending" },
  { name: "Under Review", value: "under_review" },
  { name: "Accepted", value: "accepted" },
  { name: "Denied", value: "denied" },
  { name: "Waitlisted", value: "waitlisted" },
  { name: "Interview Required", value: "interview_required" }
];

const DECISION_CHOICES = STATUS_CHOICES.filter((c) => c.value !== "pending");

const data = new SlashCommandBuilder()
  .setName("apps")
  .setDescription("Review and decide website applications from Discord.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("list")
      .setDescription("List recent website applications.")
      .addStringOption((opt) =>
        opt
          .setName("status")
          .setDescription("Filter by application status")
          .addChoices(...STATUS_CHOICES)
          .setRequired(false)
      )
      .addUserOption((opt) =>
        opt.setName("user").setDescription("Filter by applicant").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("view")
      .setDescription("Inspect an application and its submitted answers.")
      .addStringOption((opt) =>
        opt.setName("id").setDescription("Application submission UUID").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("decide")
      .setDescription("Accept, deny, waitlist, or request an interview for an application.")
      .addStringOption((opt) =>
        opt.setName("id").setDescription("Application submission UUID").setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName("status")
          .setDescription("New application status")
          .addChoices(...DECISION_CHOICES)
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName("feedback")
          .setDescription("Feedback visible to the applicant")
          .setMaxLength(1500)
          .setRequired(false)
      )
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    if (!websiteApi.isConfigured()) {
      await interaction.reply({
        content: "Website integration is not configured on this bot (`WEBSITE_URL` / `WEBSITE_BOT_API_KEY`).",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      if (sub === "list") {
        const status = interaction.options.getString("status") || undefined;
        const user = interaction.options.getUser("user");
        const res = await websiteApi.listApplications({
          status,
          discordId: user ? user.id : undefined,
          limit: 10
        });
        const rows = res.applications || [];

        if (!rows.length) {
          await interaction.editReply({ content: "No matching applications found." });
          return;
        }

        const lines = rows.map(
          (app) =>
            `• **${app.applicantGlobalName || app.applicantUsername}** (<@${app.applicantDiscordId}>) — ${app.formTitle}\n  Status: \`${app.status}\` · ID: \`${app.id}\``
        );

        const embed = createCoolEmbed({
          title: `Website Applications (${res.pagination?.total ?? rows.length})`,
          description: truncateForEmbed(lines.join("\n\n"), 3800),
          color: COLORS.brand,
          thumbnail: config.rulesThumbnailUrl
        }).setFooter({ text: "Use /apps view <id> or /apps decide <id> <status>" });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel("Open Staff Review Desk")
            .setStyle(ButtonStyle.Link)
            .setURL(`${publicSiteUrl()}/staff`)
        );

        await interaction.editReply({ embeds: [embed], components: [row] });
        return;
      }

      if (sub === "view") {
        const id = interaction.options.getString("id", true).trim();
        const res = await websiteApi.getApplication(id);
        const app = res.application || res.submission || res;
        const applicant = res.applicant || app.applicant || {};
        const form = res.form || app.form || {};
        const answers = res.answers || app.answers || [];

        const fields = answers.slice(0, 18).map((ans) => {
          const val = Array.isArray(ans.value)
            ? ans.value.join(", ")
            : ans.value !== null && ans.value !== undefined && ans.value !== ""
              ? String(ans.value)
              : "—";
          return {
            name: truncateForEmbed(
              ans.label || ans.questionLabelSnapshot || ans.questionKey || "Answer",
              250
            ),
            value: truncateForEmbed(val, 1000),
            inline: false
          };
        });

        const embed = createCoolEmbed({
          title: form.title || "Application Details",
          description: `Applicant: ${
            applicant.discordId ? `<@${applicant.discordId}>` : applicant.username || "Unknown"
          }\nStatus: \`${app.status || "unknown"}\` · Lock v${app.lockVersion || 1}`,
          color: COLORS.brand,
          thumbnail: config.rulesThumbnailUrl,
          fields
        }).setFooter({ text: `ID: ${app.id || id}` });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel("Inspect on Website")
            .setStyle(ButtonStyle.Link)
            .setURL(`${publicSiteUrl()}/staff`)
        );

        await interaction.editReply({ embeds: [embed], components: [row] });
        return;
      }

      if (sub === "decide") {
        const id = interaction.options.getString("id", true).trim();
        const status = interaction.options.getString("status", true);
        const feedback = interaction.options.getString("feedback") || null;

        const res = await websiteApi.decideApplication(id, {
          status,
          applicantFeedback: feedback,
          reviewerLabel: interaction.user.tag
        });

        await interaction.editReply({
          embeds: [
            createCoolEmbed({
              title: "Application Updated",
              description: `Application \`${res.application.id}\` is now **${res.application.status.replace(/_/g, " ")}**.`,
              color:
                status === "accepted"
                  ? COLORS.success
                  : status === "denied"
                    ? COLORS.danger
                    : COLORS.brand,
              thumbnail: config.rulesThumbnailUrl,
              fields: feedback
                ? [{ name: "Feedback Sent", value: truncateForEmbed(feedback, 1000), inline: false }]
                : []
            })
          ]
        });
      }
    } catch (error) {
      await interaction.editReply({
        content: `Could not complete request: ${error.message}`
      });
    }
  }
};
