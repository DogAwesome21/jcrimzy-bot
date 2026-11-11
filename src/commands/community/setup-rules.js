"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { createRulesEmbeds } = require("../../features/community/serverEmbeds");
const {
  addPostChannelOption,
  resolvePostChannel,
  postAndConfirm
} = require("../../utils/targetChannel");

const data = addPostChannelOption(
  new SlashCommandBuilder()
    .setName("setup-rules")
    .setDescription("Post the full server rules embed set."),
  "Channel to post the rules in (defaults to this channel)"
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
      { embeds: createRulesEmbeds() },
      `Rules posted in ${channel}.`
    );
  }
};
