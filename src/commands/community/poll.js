"use strict";

const { ChannelType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { pollNumberEmojis } = require("../../constants/index");
const { createCoolEmbed } = require("../../utils/embeds");
const { splitPipeOptions } = require("../../utils/text");
const { describeChannelProblem } = require("../../utils/targetChannel");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("poll")
  .setDescription("Create a poll with up to 10 options.")
  .addStringOption((option) =>
    option.setName("question").setDescription("Poll question").setRequired(true).setMaxLength(300)
  )
  .addStringOption((option) =>
    option
      .setName("options")
      .setDescription("Options separated by | (example: Red | Blue | Green)")
      .setRequired(true)
      .setMaxLength(900)
  )
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Where to post the poll (default: polls channel)")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(false)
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

    const question = interaction.options.getString("question", true);
    const optionsRaw = interaction.options.getString("options", true);
    const options = [...new Set(splitPipeOptions(optionsRaw))];

    if (options.length < 2 || options.length > 10) {
      await interaction.reply({
        content: "Poll options must contain between 2 and 10 entries separated by `|`.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const selectedChannel = interaction.options.getChannel("channel");
    const configuredPollsChannel = await interaction.guild.channels
      .fetch(config.pollsChannelId)
      .catch(() => null);
    const targetChannel = selectedChannel || configuredPollsChannel || interaction.channel;

    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        content: "I couldn't find a valid text channel for this poll.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const pollProblem = await describeChannelProblem(interaction, targetChannel, {
      checkMember: Boolean(selectedChannel)
    });
    if (pollProblem) {
      await interaction.reply({ content: pollProblem, flags: MessageFlags.Ephemeral });
      return;
    }

    const pollDescription = options
      .map((option, index) => `${pollNumberEmojis[index]} ${option}`)
      .join("\n");

    const pollMessage = await targetChannel.send(
      withBrandAssets({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "📊 New Poll",
            description: `**${question}**\n\n${pollDescription}`,
            color: COLORS.brand,
            thumbnail: config.rulesThumbnailUrl,
            fields: [{ name: "Started By", value: `${interaction.user}` }]
          })
        ]
      })
    );

    for (let i = 0; i < options.length; i += 1) {
      await pollMessage.react(pollNumberEmojis[i]).catch(() => null);
    }

    await interaction.reply({
      content: `Poll posted in ${targetChannel}: [Jump to Poll](${pollMessage.url})`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }
};
