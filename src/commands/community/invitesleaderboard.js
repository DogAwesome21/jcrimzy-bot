"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getSortedInviteEntries } = require("../../features/invites/invites");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("invitesleaderboard")
  .setDescription("Show invite leaderboard.");

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Use this in a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const entries = getSortedInviteEntries(interaction.guildId).slice(0, 10);
    const body = entries.length
      ? entries
          .map((entry, i) => `**${i + 1}.** <@${entry.userId}> - **${entry.count}** invites`)
          .join("\n")
      : "No invite data yet.";
    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: "Invite Leaderboard",
          description: body,
          color: COLORS.brand
        })
      ]
    });
    return;
  }
};
