"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getLevelFromXp, getSortedXpEntries, getXpData, xpNeeded } = require("../../features/xp/xp");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("level")
  .setDescription("Show a member's XP level.")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Member to check (defaults to yourself)")
      .setRequired(false)
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Use this in a server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const targetUser = interaction.options.getUser("user") || interaction.user;
    const data = getXpData(interaction.guildId, targetUser.id);

    const level = getLevelFromXp(data.xp);

    const xpForCurrentLevel = xpNeeded(level);
    const xpForNextLevel = xpNeeded(level + 1);

    const progressXp = data.xp - xpForCurrentLevel;
    const neededXp = xpForNextLevel - xpForCurrentLevel;

    const sorted = getSortedXpEntries(interaction.guildId);
    const rankIndex = sorted.findIndex((entry) => entry.userId === targetUser.id);
    const rank = rankIndex === -1 ? sorted.length + 1 : rankIndex + 1;

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: `${targetUser.username}'s Level`,
          color: COLORS.brand,
          description: `Level **${level}**`,
          thumbnail: targetUser.displayAvatarURL({ size: 256 }),
          fields: [
            { name: "Total XP", value: `${data.xp}`, inline: true },
            { name: "Progress", value: `${progressXp}/${neededXp}`, inline: true },
            { name: "Rank", value: `#${rank}`, inline: true }
          ]
        })
      ]
    });

    return;
  }
};
