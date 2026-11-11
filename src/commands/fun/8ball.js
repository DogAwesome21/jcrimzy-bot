"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { eightBallAnswers } = require("../../constants/index");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("8ball")
  .setDescription("Ask the magic 8-ball a question.")
  .addStringOption((option) =>
    option.setName("question").setDescription("Your question").setRequired(true).setMaxLength(300)
  );

module.exports = {
  data,
  async execute(interaction) {
    const question = interaction.options.getString("question", true);
    const answer = eightBallAnswers[Math.floor(Math.random() * eightBallAnswers.length)];

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "🎱 Magic 8-Ball",
          description: `**Question:** ${question}\n**Answer:** ${answer}`,
          color: COLORS.brand
        })
      ]
    });
    return;
  }
};
