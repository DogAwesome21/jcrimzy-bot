"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  MessageFlags
} = require("discord.js");
const config = require("../../config/index");
const { getGuildEventData } = require("../../features/events/events");
const websiteApi = require("../../services/websiteApi");
const { publicSiteUrl } = require("../../services/webSync/notifications");
const { createCoolEmbed } = require("../../utils/embeds");
const { formatDurationShort } = require("../../utils/time");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("countdown")
  .setDescription("Show countdown to the next upcoming Jcrimzy Event.");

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
        const res = await websiteApi.listEvents("upcoming");
        const nextEv = Array.isArray(res.events) && res.events.length ? res.events[0] : null;
        if (nextEv) {
          const startMs = new Date(nextEv.startsAt).getTime();
          const msLeft = startMs - Date.now();
          const statusLine =
            msLeft > 0
              ? `Starts in **${formatDurationShort(msLeft)}**.`
              : "This event start time has already passed.";
          const fields = [
            { name: "Start Time", value: `<t:${Math.floor(startMs / 1000)}:F>`, inline: true },
            { name: "Version", value: nextEv.minecraftVersion || "Java 1.21.4", inline: true }
          ];
          if (nextEv.registrationClosesAt) {
            const closeSec = Math.floor(new Date(nextEv.registrationClosesAt).getTime() / 1000);
            fields.push({ name: "Applications Due", value: `<t:${closeSec}:R>`, inline: true });
          }

          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel("View Event")
              .setStyle(ButtonStyle.Link)
              .setURL(`${publicSiteUrl()}/events/${nextEv.slug}`)
          );

          await interaction.reply({
            embeds: [
              createCoolEmbed({
                title: "Event Countdown",
                description: `${statusLine}\n\n**${nextEv.title}**`,
                color: COLORS.brand,
                thumbnail: config.rulesThumbnailUrl,
                fields
              }).setFooter({ text: "Synced from jcrimzy.com" })
            ],
            components: [row]
          });
          return;
        }
      } catch (error) {
        console.warn("[countdown] Falling back to local event state:", error.message);
      }
    }

    const guildEvents = getGuildEventData(interaction.guildId);
    if (!guildEvents.upcoming) {
      await interaction.reply({
        content: "No upcoming event is currently configured.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const msLeft = guildEvents.upcoming.startAt - Date.now();
    const status =
      msLeft > 0
        ? `Starts in **${formatDurationShort(msLeft)}**.`
        : "This event start time has already passed.";

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: "Event Countdown",
          description: `${status}\n\n**${guildEvents.upcoming.title}**`,
          color: COLORS.brand,
          thumbnail: config.rulesThumbnailUrl,
          fields: [
            {
              name: "Start Time",
              value: `<t:${Math.floor(guildEvents.upcoming.startAt / 1000)}:F>`,
              inline: true
            },
            {
              name: "Host",
              value: `<@${guildEvents.upcoming.hostId}>`,
              inline: true
            }
          ]
        })
      ]
    });
  }
};
