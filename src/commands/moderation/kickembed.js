"use strict";

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder } = require("discord.js");
const config = require("../../config/index");
const { sendActionLog } = require("../../services/actionLog");
const { botState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const {
  resolvePostChannel,
  postAndConfirm,
  addPostChannelOption
} = require("../../utils/targetChannel");
const { COLORS } = require("../../constants/colors");

const data = addPostChannelOption(
  new SlashCommandBuilder()
    .setName("kickembed")
    .setDescription("Post the bot-trap warning embed in the security channel.")
    .setDefaultMemberPermissions(null),
  "Channel to post in (defaults to the configured security trap channel)"
);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const trapChannel = await resolvePostChannel(interaction, {
      fallback: config.compromisedAccountChannelId,
      notFoundMessage: "Could not find the security trap channel."
    });
    if (!trapChannel) return;

    const kickCount = botState.security?.compromisedKicks || 0;

    const trapEmbed = createCoolEmbed({
      title: "DO NOT SEND MESSAGES HERE.",
      description:
        "📦\n\n**THIS CHANNEL IS TO TRAP BOTS. DO NOT SEND MESSAGES HERE. YOU WILL BE BANNED.**",
      color: COLORS.danger,
      thumbnail: config.rulesThumbnailUrl
    });

    const counterRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("kickembed:counter")
        .setLabel(`Kicks: ${kickCount}`)
        .setEmoji("👢")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)
    );

    const posted = await postAndConfirm(
      interaction,
      trapChannel,
      { embeds: [trapEmbed], components: [counterRow] },
      trapChannel.id === config.compromisedAccountChannelId
        ? `Posted the trap warning embed in ${trapChannel}.`
        : `Posted the trap warning embed in ${trapChannel}. Note: automatic trap bans only watch <#${config.compromisedAccountChannelId}>, so this channel is NOT a working trap.`
    );
    if (!posted) return;

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/kickembed used by <@${interaction.user.id}>`,
      fields: [
        { name: "Channel", value: `${trapChannel}`, inline: true },
        { name: "Kicks So Far", value: `${kickCount}`, inline: true }
      ]
    });
    return;
  }
};
