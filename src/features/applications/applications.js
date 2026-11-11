"use strict";

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const config = require("../../config/index");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const createApplicationSetupPayload = ({ type }) => {
  const isStaff = type === "staff";
  const title = isStaff ? "🛡️ Staff Applications" : "🏆 Player Applications";
  const description = isStaff
    ? "Staff Applications are now open!"
    : "Player Applications are now open!";

  const embed = createCoolEmbed({
    title,
    description: `${description}\n\nClick **Apply** below to open the application page on our website.`,
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl
  }).setFooter({ text: "Jcrimzy Events Applications" });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("Apply")
      .setStyle(ButtonStyle.Link)
      .setURL(config.applicationsWebsiteUrl)
  );

  return { embed, row };
};

const createAbsenceSetupPayload = () => {
  const embed = createCoolEmbed({
    title: "Absence Ticket System",
    description: [
      "Please keep in mind all event participants will have to join on all days!",
      "",
      "Unless an absence ticket is made for that specific day.",
      "",
      "If you do not show up to the event without making an absence ticket, you will be kicked from the event and replaced."
    ].join("\n"),
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl
  }).setFooter({ text: "Jcrimzy Events Absence Tickets" });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("absence:ticket")
      .setLabel("Absence Ticket")
      .setStyle(ButtonStyle.Primary)
  );

  return { embed, row };
};

const createAbsenceReviewButtons = (applicantId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`absence:review:accept:${applicantId}`)
      .setLabel("Accept")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`absence:review:reject:${applicantId}`)
      .setLabel("Reject")
      .setStyle(ButtonStyle.Danger)
  );

const getAbsenceFieldValue = (embed, fieldName) => {
  if (!embed || !Array.isArray(embed.fields)) return "Not provided";
  const field = embed.fields.find((entry) => entry.name === fieldName);
  return field && field.value ? field.value : "Not provided";
};

module.exports = {
  createApplicationSetupPayload,
  createAbsenceSetupPayload,
  createAbsenceReviewButtons,
  getAbsenceFieldValue
};
