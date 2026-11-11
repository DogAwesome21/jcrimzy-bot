"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { createPartnershipEmbed } = require("../../features/community/serverEmbeds");
const {
  addPostChannelOption,
  resolvePostChannel,
  postAndConfirm
} = require("../../utils/targetChannel");

const data = addPostChannelOption(
  new SlashCommandBuilder()
    .setName("partnership-setup")
    .setDescription("Post the partnership guidelines embed.")
    .setDefaultMemberPermissions(null),
  "Channel to post the guidelines in (defaults to this channel)"
);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const channel = await resolvePostChannel(interaction, { fallback: "current" });
    if (!channel) return;

    await postAndConfirm(
      interaction,
      channel,
      { embeds: [createPartnershipEmbed()] },
      `Partnership guidelines posted in ${channel}.`
    );
  }
};
