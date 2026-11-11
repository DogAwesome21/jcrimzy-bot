"use strict";

const { SlashCommandBuilder } = require("discord.js");
const config = require("../../config/index");
const { createApplicationSetupPayload } = require("../../features/applications/applications");
const {
  addPostChannelOption,
  resolvePostChannel,
  postAndConfirm
} = require("../../utils/targetChannel");

const data = addPostChannelOption(
  new SlashCommandBuilder()
    .setName("playerapplications-setup")
    .setDescription("Post the player applications embed in the applications channel.")
    .setDefaultMemberPermissions(null),
  "Channel to post in (defaults to the configured player applications channel)"
);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const channel = await resolvePostChannel(interaction, {
      fallback: config.playerApplicationsChannelId,
      notFoundMessage: `Player applications channel not found (<#${config.playerApplicationsChannelId}>).`
    });
    if (!channel) return;

    const payload = createApplicationSetupPayload({ type: "player" });
    await postAndConfirm(
      interaction,
      channel,
      { embeds: [payload.embed], components: [payload.row] },
      `Player application embed posted in ${channel}.`
    );
  }
};
