"use strict";

const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  name: "messageDelete",
  once: false,
  async execute(client, message) {
    if (!message.guild) return;
    if (message.channelId !== config.countingChannelId) return;
    if (!botState.counting.enabled) return;

    const last = botState.counting.lastMessage;
    if (!last || last.id !== message.id) return;

    const prev = botState.counting.history.pop();
    if (!prev) return;

    botState.counting.current = prev.current;
    botState.counting.lastUserId = prev.lastUserId;
    botState.counting.lastMessage = prev.lastMessage;

    saveBotState(botState);

    await message.channel.send(
      withBrandAssets({
        embeds: [
          createCoolEmbed({
            title: "🗑️ Delete rollback triggered",
            description: "Count restored.",
            color: COLORS.danger,
            fields: [
              { name: "Restored count", value: `${prev.current}`, inline: true },
              { name: "Next count", value: `${prev.current + 1}`, inline: true }
            ]
          })
        ]
      })
    );
  }
};
