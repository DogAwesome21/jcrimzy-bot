"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { createCoolEmbed } = require("../../utils/embeds");
const { splitPipeOptions } = require("../../utils/text");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("choose")
  .setDescription("Pick one option from a list.")
  .addStringOption((option) =>
    option
      .setName("options")
      .setDescription("Options separated by | (example: Sword | Bow | Trident)")
      .setRequired(true)
      .setMaxLength(900)
  );

module.exports = {
  data,
  async execute(interaction) {
    const raw = interaction.options.getString("options", true);
    const options = splitPipeOptions(raw);
    if (options.length < 2 || options.length > 20) {
      await interaction.reply({
        content: "Provide between 2 and 20 options separated by `|`.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const picked = options[Math.floor(Math.random() * options.length)];
    await interaction.reply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "🎯 Choice Selected",
          description: `**Picked:** ${picked}`,
          color: COLORS.brand,
          fields: [{ name: "Options", value: options.join(" | ").slice(0, 1024) }]
        })
      ]
    });
    return;
  }
};
