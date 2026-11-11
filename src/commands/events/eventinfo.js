"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { createEventInfoEmbed } = require("../../features/events/events");

const data = new SlashCommandBuilder()
  .setName("eventinfo")
  .setDescription("Show current upcoming Jcrimzy Event info.");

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

    await interaction.reply({ embeds: [createEventInfoEmbed(interaction.guildId)] });
    return;
  }
};
