"use strict";

const { messageCache } = require("../../features/logging/messageCache");

module.exports = {
  name: "messageCreate",
  once: false,
  execute(client, message) {
    if (!message.guild || message.author.bot) return;

    messageCache.set(message.id, {
      content: message.content,
      attachments: message.attachments.map((a) => a.url),
      author: {
        tag: message.author.tag,
        id: message.author.id
      },
      channel: message.channel.toString(),
      channelId: message.channelId,
      createdTimestamp: message.createdTimestamp
    });
  }
};
