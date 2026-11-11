"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getInviteCount, getSortedInviteEntries } = require("../../features/invites/invites");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("invites")
  .setDescription("Show invite count for a member.")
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
    const count = getInviteCount(interaction.guildId, targetUser.id);
    const rankEntries = getSortedInviteEntries(interaction.guildId);
    const rankIdx = rankEntries.findIndex((entry) => entry.userId === targetUser.id);
    const rank = rankIdx === -1 ? rankEntries.length + 1 : rankIdx + 1;
    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: `${targetUser.username}'s Invites`,
          description: `${targetUser} has **${count}** invites.`,
          color: COLORS.brand,
          thumbnail: targetUser.displayAvatarURL({ size: 256 }),
          fields: [{ name: "Rank", value: `#${rank}`, inline: true }]
        })
      ]
    });
    return;
  }
};
