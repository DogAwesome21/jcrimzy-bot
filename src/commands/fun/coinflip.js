"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("coinflip")
  .setDescription("Flip a coin or place a gambling bet.")
  .addStringOption((option) =>
    option
      .setName("guess")
      .setDescription("Optional guess (and required when using bet)")
      .setRequired(false)
      .addChoices({ name: "Heads", value: "heads" }, { name: "Tails", value: "tails" })
  )
  .addStringOption((option) =>
    option
      .setName("bet")
      .setDescription("Optional gambling bet amount (`all` and `half` supported)")
      .setRequired(false)
      .setMaxLength(20)
  );

module.exports = {
  data,
  async execute(interaction) {
    const guess = interaction.options.getString("guess");
    const result = Math.random() < 0.5 ? "heads" : "tails";
    const win = guess ? guess === result : null;
    const embed = createCoolEmbed({
      user: interaction.user,
      title: "Coin Flip",
      color: COLORS.brand,
      description: guess
        ? `${interaction.user} guessed **${guess}**.\nResult: **${result}**.\n${
            win ? "You won." : "You lost."
          }`
        : `${interaction.user} flipped **${result}**.`
    });
    await interaction.reply({ embeds: [embed] });
    return;
  }
};
