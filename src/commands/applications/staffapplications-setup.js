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
    .setName("staffapplications-setup")
    .setDescription("Post the staff applications embed in the applications channel.")
    .setDefaultMemberPermissions(null),
  "Channel to post in (defaults to the configured staff applications channel)"
);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const channel = await resolvePostChannel(interaction, {
      fallback: config.staffApplicationsChannelId,
      notFoundMessage: `Staff applications channel not found (<#${config.staffApplicationsChannelId}>).`
    });
    if (!channel) return;

    const payload = createApplicationSetupPayload({ type: "staff" });
    await postAndConfirm(
      interaction,
      channel,
      { embeds: [payload.embed], components: [payload.row] },
      `Staff application embed posted in ${channel}.`
    );
  }
};
