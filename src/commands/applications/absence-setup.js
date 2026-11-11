"use strict";

const { SlashCommandBuilder } = require("discord.js");
const config = require("../../config/index");
const { createAbsenceSetupPayload } = require("../../features/applications/applications");
const {
  addPostChannelOption,
  resolvePostChannel,
  postAndConfirm
} = require("../../utils/targetChannel");

const data = addPostChannelOption(
  new SlashCommandBuilder()
    .setName("absence-setup")
    .setDescription("Post the absence ticket setup embed in the absence channel.")
    .setDefaultMemberPermissions(null),
  "Channel to post in (defaults to the configured absence channel)"
);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const channel = await resolvePostChannel(interaction, {
      fallback: config.absenceSetupChannelId,
      notFoundMessage: `Absence setup channel not found (<#${config.absenceSetupChannelId}>).`
    });
    if (!channel) return;

    const payload = createAbsenceSetupPayload();
    await postAndConfirm(
      interaction,
      channel,
      { embeds: [payload.embed], components: [payload.row] },
      `Absence setup embed posted in ${channel}.`
    );
  }
};
