"use strict";

const config = require("../../config");
const {
  botState,
  saveBotState,
  ticketState,
  saveTicketState
} = require("../../services/storage");
const { forgetReactionRoleChannel } = require("../../features/reactionRoles/reactionRoles");

module.exports = {
  name: "channelDelete",
  once: false,
  async execute(client, channel) {
    if (!config.dataCleanupEnabled) return;

    if (ticketState.tickets[channel.id]) {
      delete ticketState.tickets[channel.id];
      saveTicketState(ticketState);
    }

    if (channel.guild && forgetReactionRoleChannel(channel.guild.id, channel.id) > 0) {
      saveBotState(botState);
    }
  }
};
