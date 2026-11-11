"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getSortedXpEntries } = require("../../features/xp/xp");
const { gamblingModule } = require("../../services/gambling");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("leaderboard")
  .setDescription("Show XP or gambling economy leaderboards.")
  .addStringOption((option) =>
    option
      .setName("type")
      .setDescription("Leaderboard type (default: xp)")
      .setRequired(false)
      .addChoices(
        { name: "XP", value: "xp" },
        { name: "Wallet", value: "wallet" },
        { name: "Bank", value: "bank" },
        { name: "Net Worth", value: "networth" },
        { name: "Wins", value: "wins" },
        { name: "Losses", value: "losses" },
        { name: "Total Gambled", value: "totalgambled" },
        { name: "Total Won", value: "totalwon" },
        { name: "Total Lost", value: "totallost" }
      )
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Use this in a server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const leaderboardType = interaction.options.getString("type") || "xp";
    if (leaderboardType !== "xp") {
      const handledByGamblingLeaderboard = await gamblingModule.handleEconomyLeaderboardType(
        interaction,
        leaderboardType
      );
      if (handledByGamblingLeaderboard) return;
    }
    const entries = getSortedXpEntries(interaction.guildId).slice(0, 10);
    const lines = entries.length
      ? entries
          .map(
            (entry, index) =>
              `**${index + 1}.** <@${entry.userId}> - Level **${entry.level}** (${entry.xp} XP)`
          )
          .join("\n")
      : "No XP data yet.";
    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: "XP Leaderboard",
          description: lines,
          color: COLORS.brand
        })
      ]
    });
    return;
  }
};
