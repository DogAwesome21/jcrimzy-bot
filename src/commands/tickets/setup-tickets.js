"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { createTicketPanel } = require("../../features/tickets/tickets");
const {
  addPostChannelOption,
  resolvePostChannel,
  postAndConfirm
} = require("../../utils/targetChannel");

const data = addPostChannelOption(
  new SlashCommandBuilder()
    .setName("setup-tickets")
    .setDescription("Post the ticket creation panel.")
    .setDefaultMemberPermissions(null),
  "Channel to post the ticket panel in (defaults to this channel)"
);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const channel = await resolvePostChannel(interaction, { fallback: "current" });
    if (!channel) return;

    const panel = createTicketPanel();
    await postAndConfirm(
      interaction,
      channel,
      { embeds: [panel.embed], components: [panel.row] },
      `Ticket panel posted in ${channel}.`
    );
  }
};
