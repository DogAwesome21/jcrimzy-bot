"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("startcounting")
  .setDescription("Enable counting mode in the configured counting channel.")
  .setDefaultMemberPermissions(null);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    botState.counting.enabled = true;
    saveBotState(botState);

    await interaction.reply({
      content: `Counting is now active in <#${config.countingChannelId}>. Current number: **${botState.counting.current}**`,
      flags: MessageFlags.Ephemeral
    });

    const channel = await interaction.guild.channels
      .fetch(config.countingChannelId)
      .catch(() => null);
    if (channel && channel.isTextBased()) {
      const embed = createCoolEmbed({
        title: "Counting Started",
        description: `Counting is now live.\nNext number is **${botState.counting.current + 1}**.`,
        color: COLORS.brand
      });
      await channel.send(withBrandAssets({ embeds: [embed] })).catch(() => null);
    }
    return;
  }
};
