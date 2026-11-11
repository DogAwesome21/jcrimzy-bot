"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { getGuildEventData } = require("../../features/events/events");
const { createCoolEmbed } = require("../../utils/embeds");
const { formatDurationShort } = require("../../utils/time");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("countdown")
  .setDescription("Show countdown to the next configured event.");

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
          title: "⏳ Event Countdown",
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
    return;
  }
};
