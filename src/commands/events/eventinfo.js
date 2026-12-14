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
const { createEventInfoEmbed } = require("../../features/events/events");
const websiteApi = require("../../services/websiteApi");
const { publicSiteUrl } = require("../../services/webSync/notifications");
const { createCoolEmbed } = require("../../utils/embeds");

const data = new SlashCommandBuilder()
  .setName("eventinfo")
  .setDescription("Show current upcoming Jcrimzy Event info.");

const buildWebsiteEventReply = (events) => {
  const active =
    events.find((ev) => ev.status === "ongoing") ||
    events.find((ev) => ev.status === "upcoming" && ev.featured) ||
    events.find((ev) => ev.status === "upcoming") ||
    events[0];

  if (!active) return null;

  const startUnix = Math.floor(new Date(active.startsAt).getTime() / 1000);
  const fields = [
    { name: "Status", value: active.status.replace(/_/g, " "), inline: true },
    { name: "Category", value: active.category || "Event", inline: true },
    { name: "Version", value: active.minecraftVersion || "Java 1.21.4", inline: true },
    { name: "Starts", value: `<t:${startUnix}:F>`, inline: true },
    { name: "Countdown", value: `<t:${startUnix}:R>`, inline: true }
  ];

  if (active.registrationClosesAt) {
    const closeUnix = Math.floor(new Date(active.registrationClosesAt).getTime() / 1000);
    fields.push({ name: "Applications Due", value: `<t:${closeUnix}:f>`, inline: true });
  }

  if (active.maxParticipants) {
    fields.push({
      name: "Roster",
      value: `${active.registrationCount || 0} / ${active.maxParticipants} spots`,
      inline: true
    });
  }

  const embed = createCoolEmbed({
    title: active.title,
    description: active.subtitle || "Scheduled Jcrimzy Events session.",
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl,
    fields
  }).setFooter({ text: "Synced from jcrimzy.com" });

  const base = publicSiteUrl();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("View Event & Schedule")
      .setStyle(ButtonStyle.Link)
      .setURL(`${base}/events/${active.slug}`),
    new ButtonBuilder()
      .setLabel("Apply")
      .setStyle(ButtonStyle.Link)
      .setURL(`${base}/apply`)
  );

  return { embeds: [embed], components: [row] };
};

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (websiteApi.isConfigured()) {
      try {
        const res = await websiteApi.listEvents();
        const reply = buildWebsiteEventReply(res.events || []);
        if (reply) {
          await interaction.reply(reply);
          return;
        }
      } catch (error) {
        console.warn("[eventinfo] Falling back to local event state:", error.message);
      }
    }

    await interaction.reply({ embeds: [createEventInfoEmbed(interaction.guildId)] });
  }
};
