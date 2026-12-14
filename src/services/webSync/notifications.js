"use strict";

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require("discord.js");
const config = require("../../config");
const { COLORS } = require("../../constants/colors");
const { fetchUserSafe } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");
const { truncateForEmbed } = require("../../utils/text");
const websiteApi = require("../websiteApi");

const STATUS_META = {
  accepted: { label: "Accepted", color: COLORS.success },
  denied: { label: "Denied", color: COLORS.danger },
  waitlisted: { label: "Waitlisted", color: COLORS.warning },
  under_review: { label: "Under Review", color: COLORS.brand },
  interview_required: { label: "Interview Required", color: COLORS.warning }
};

const publicSiteUrl = () => {
  const fromConfig = String(config.applicationsWebsiteUrl || "").trim().replace(/\/+$/, "");
  if (fromConfig) {
    try {
      return new URL(fromConfig).origin;
    } catch {
      return fromConfig;
    }
  }
  return websiteApi.getBaseUrl() || "https://jcrimzy.com";
};

const canSendToChannel = (guild, channel) => {
  if (!channel || !channel.isTextBased()) return false;
  const me = guild.members.me;
  if (!me) return true;
  const perms = channel.permissionsFor(me);
  return Boolean(
    perms &&
      perms.has(PermissionFlagsBits.ViewChannel) &&
      perms.has(PermissionFlagsBits.SendMessages)
  );
};

const buildLinkRow = (label, url) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url)
  );

const notifyApplicationSubmitted = async ({ guild, payload }) => {
  const category = String(payload.category || "event").toLowerCase();
  const preferredChannelId =
    process.env.WEBSITE_STAFF_REVIEW_CHANNEL_ID ||
    (category === "staff" ? config.staffApplicationsChannelId : config.modLogChannelId);

  const channel = preferredChannelId ? guild.channels.cache.get(preferredChannelId) : null;
  if (!canSendToChannel(guild, channel)) {
    return { ok: true, message: "No staff review notification channel configured; skipped." };
  }

  const applicantMention = payload.applicantDiscordId
    ? `<@${payload.applicantDiscordId}>`
    : payload.applicantUsername || "Applicant";

  const embed = createCoolEmbed({
    title: "New Website Application",
    description: `${applicantMention} submitted **${payload.formTitle || "an application"}**.`,
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Form", value: String(payload.formTitle || payload.formSlug || "Application"), inline: true },
      { name: "Category", value: String(payload.category || "event"), inline: true },
      {
        name: "Submission ID",
        value: `\`${String(payload.submissionId || "unknown").slice(0, 36)}\``,
        inline: false
      }
    ]
  }).setFooter({ text: "Use /apps view or open the Staff Review Desk on the website" });

  await channel.send({
    embeds: [embed],
    components: [buildLinkRow("Open Staff Review Desk", `${publicSiteUrl()}/staff`)]
  });

  return { ok: true, message: `Posted application notice in #${channel.name}.` };
};

const notifyApplicationDecision = async ({ payload }) => {
  const discordId = String(payload.applicantDiscordId || "").trim();
  if (!/^\d{15,25}$/.test(discordId)) {
    return { ok: true, message: "No valid Discord user ID on submission; DM skipped." };
  }

  const statusKey = String(payload.status || "under_review");
  const meta = STATUS_META[statusKey] || { label: statusKey, color: COLORS.brand };
  const user = await fetchUserSafe(discordId);
  if (!user) {
    return { ok: false, message: "Could not find Discord user to DM." };
  }

  const fields = [
    { name: "Application", value: String(payload.formTitle || "Application"), inline: true },
    { name: "Status", value: meta.label, inline: true }
  ];

  if (payload.applicantFeedback) {
    fields.push({
      name: "Staff Feedback",
      value: truncateForEmbed(String(payload.applicantFeedback), 1000),
      inline: false
    });
  }

  const embed = createCoolEmbed({
    title: `Application Update: ${meta.label}`,
    description: `Your application for **${payload.formTitle || "Jcrimzy Events"}** has been updated.`,
    color: meta.color,
    thumbnail: config.rulesThumbnailUrl,
    fields
  }).setFooter({ text: "Jcrimzy Events" });

  try {
    await user.send({
      embeds: [embed],
      components: [buildLinkRow("View on Dashboard", `${publicSiteUrl()}/dashboard`)]
    });
    return { ok: true, message: `Sent ${meta.label} DM to ${user.tag}.` };
  } catch (error) {
    return { ok: false, message: `Could not DM user (${error.message}).` };
  }
};

const notifyInterviewRequested = async ({ payload }) => {
  const discordId = String(payload.applicantDiscordId || "").trim();
  if (!/^\d{15,25}$/.test(discordId)) {
    return { ok: true, message: "No valid Discord user ID; interview DM skipped." };
  }

  const user = await fetchUserSafe(discordId);
  if (!user) {
    return { ok: false, message: "Could not find Discord user to DM." };
  }

  const info = payload.interviewInfo && typeof payload.interviewInfo === "object"
    ? payload.interviewInfo
    : {};
  const fields = [
    { name: "Application", value: String(payload.formTitle || "Application"), inline: false }
  ];
  if (info.scheduledAt) {
    fields.push({ name: "Scheduled Time", value: String(info.scheduledAt), inline: true });
  }
  if (info.location) {
    fields.push({ name: "Location", value: String(info.location), inline: true });
  }
  if (info.instructions || payload.applicantFeedback) {
    fields.push({
      name: "Instructions",
      value: truncateForEmbed(String(info.instructions || payload.applicantFeedback), 1000),
      inline: false
    });
  }

  const embed = createCoolEmbed({
    title: "Interview Requested",
    description: "Staff would like to schedule a short interview regarding your application.",
    color: COLORS.warning,
    thumbnail: config.rulesThumbnailUrl,
    fields
  }).setFooter({ text: "Jcrimzy Events" });

  try {
    await user.send({
      embeds: [embed],
      components: [buildLinkRow("View Details on Dashboard", `${publicSiteUrl()}/dashboard`)]
    });
    return { ok: true, message: `Sent interview invite DM to ${user.tag}.` };
  } catch (error) {
    return { ok: false, message: `Could not DM user (${error.message}).` };
  }
};

const notifyAnnouncementPublished = async ({ guild, payload }) => {
  const channelId = process.env.WEBSITE_ANNOUNCEMENT_CHANNEL_ID;
  if (!channelId) {
    return { ok: true, message: "WEBSITE_ANNOUNCEMENT_CHANNEL_ID not set; skipped channel post." };
  }
  const channel = guild.channels.cache.get(channelId);
  if (!canSendToChannel(guild, channel)) {
    return { ok: false, message: "Configured announcement channel is unavailable." };
  }

  const embed = createCoolEmbed({
    title: String(payload.title || "Community Announcement"),
    description: truncateForEmbed(String(payload.body || ""), 3500),
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl
  }).setFooter({ text: `Jcrimzy Events · ${payload.tag || "Announcement"}` });

  await channel.send({
    embeds: [embed],
    components: [buildLinkRow("Open jcrimzy.com", publicSiteUrl())]
  });
  return { ok: true, message: `Posted announcement to #${channel.name}.` };
};

const NOTIFICATION_HANDLERS = {
  notify_application_submitted: notifyApplicationSubmitted,
  notify_application_decision: notifyApplicationDecision,
  notify_interview_requested: notifyInterviewRequested,
  notify_announcement_published: notifyAnnouncementPublished
};

module.exports = { NOTIFICATION_HANDLERS, publicSiteUrl };
