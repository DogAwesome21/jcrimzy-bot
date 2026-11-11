"use strict";

const { sendActionLog } = require("../../services/actionLog");
const fmt = require("../../services/logFormat");
const { messageCache } = require("../../features/logging/messageCache");

const UNKNOWN_BEFORE = "Not available (the message was sent before the bot could see it)";

module.exports = {
  name: "messageUpdate",
  once: false,
  async execute(client, oldMessage, newMessage) {
    if (newMessage.partial) {
      newMessage = await newMessage.fetch().catch(() => null);
      if (!newMessage) return;
    }
    if (!newMessage.guild || !newMessage.author || newMessage.author.bot) return;

    const cached = messageCache.get(newMessage.id);

    const before = oldMessage.partial ? (cached ? cached.content : null) : oldMessage.content;
    const after = newMessage.content || "";

    const remember = () =>
      messageCache.set(newMessage.id, {
        content: after,
        attachments: [...newMessage.attachments.values()].map((attachment) => attachment.url),
        author: { tag: newMessage.author.tag, id: newMessage.author.id },
        channel: newMessage.channel.toString(),
        channelId: newMessage.channelId,
        createdTimestamp: newMessage.createdTimestamp
      });

    if (before !== null && before === after) {

      return;
    }

    const isFreshEdit =
      newMessage.editedTimestamp && Date.now() - newMessage.editedTimestamp < 15000;
    if (before === null && !isFreshEdit) return;

    remember();

    await sendActionLog({
      guild: newMessage.guild,
      type: "message",
      executor: newMessage.author,
      title: "Message Edited",
      description: `${newMessage.author} edited a message in ${newMessage.channel}. [Jump to message](${newMessage.url})`,
      fields: [
        fmt.userField(newMessage.author, "Author"),
        fmt.channelField(newMessage.channel),
        { name: "Message ID", value: fmt.code(newMessage.id), inline: true },
        { name: "Before", value: before === null ? UNKNOWN_BEFORE : fmt.clip(before, 1000) },
        { name: "After", value: after ? fmt.clip(after, 1000) : "None" }
      ]
    });
  }
};
