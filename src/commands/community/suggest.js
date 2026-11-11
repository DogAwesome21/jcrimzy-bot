"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("suggest")
  .setDescription("Send a suggestion to the server suggestion channel.")
  .addStringOption((option) =>
    option
      .setName("idea")
      .setDescription("Your suggestion")
      .setRequired(true)
      .setMinLength(8)
      .setMaxLength(1000)
  );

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

    const idea = interaction.options.getString("idea", true);
    const targetChannel = await interaction.guild.channels
      .fetch(config.suggestionsChannelId)
      .catch(() => null);

    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        content: `Suggestions channel is not configured correctly (<#${config.suggestionsChannelId}>).`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const suggestionMessage = await targetChannel.send(
      withBrandAssets({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "💡 New Suggestion",
            description: idea,
            color: COLORS.brand,
            thumbnail: interaction.user.displayAvatarURL({ size: 256 }),
            fields: [
              { name: "Author", value: `${interaction.user}`, inline: true },
              { name: "User ID", value: interaction.user.id, inline: true }
            ]
          })
        ]
      })
    );

    await suggestionMessage.react("👍").catch(() => null);
    await suggestionMessage.react("👎").catch(() => null);

    await interaction.reply({
      content: `Suggestion posted in ${targetChannel}. Thank you!`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }
};
