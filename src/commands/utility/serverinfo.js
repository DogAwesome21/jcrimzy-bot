"use strict";

const { ChannelType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("serverinfo")
  .setDescription("Show server details and stats.");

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

    const guild = interaction.guild;
    const owner = await guild.fetchOwner().catch(() => null);
    const textChannels = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText).size;
    const voiceChannels = guild.channels.cache.filter(
      (c) => c.type === ChannelType.GuildVoice
    ).size;

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: `${guild.name} • Server Info`,
          color: COLORS.brand,
          thumbnail: guild.iconURL({ size: 256 }) || config.rulesThumbnailUrl,
          fields: [
            { name: "Owner", value: owner ? `${owner}` : "Unknown", inline: true },
            { name: "Members", value: `${guild.memberCount}`, inline: true },
            {
              name: "Created",
              value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:F>`,
              inline: true
            },
            { name: "Boosts", value: `${guild.premiumSubscriptionCount || 0}`, inline: true },
            { name: "Roles", value: `${guild.roles.cache.size}`, inline: true },
            { name: "Text/Voice", value: `${textChannels}/${voiceChannels}`, inline: true }
          ]
        })
      ]
    });
    return;
  }
};
