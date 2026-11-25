"use strict";

const config = require("../../config");
const { sendActionLog } = require("../../services/actionLog");
const { findMessageDeleter } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");
const { messageCache } = require("../../features/logging/messageCache");
const { alertLogDelete } = require("../../features/alerts/alerts");

const NOT_AVAILABLE = "Not available (the message was sent before the bot could see it)";

const userStub = (id) => ({ id, toString: () => `<@${id}>` });

module.exports = {
  name: "messageDelete",
  once: false,
  async execute(client, message) {
    if (!message.guild) return;

    if (message.channelId === config.moderationLogChannelId) alertLogDelete(message);

    const cached = messageCache.get(message.id);
    messageCache.delete(message.id);

    let authorId;
    let found;
    if (cached) {
      authorId = cached.author.id;
      found = await findMessageDeleter(message.guild, {
        authorId,
        channelId: message.channelId
      });
    } else {

      if (message.author && message.author.bot) return;
      found = await findMessageDeleter(message.guild, { channelId: message.channelId });
      if (!found || !found.entry.target || found.entry.target.bot) return;
      authorId = found.entry.target.id;
    }

    const content = cached ? cached.content : null;
    const attachments = cached ? cached.attachments || [] : [];
    const fields = [
      fmt.userField(userStub(authorId), "Author"),
      fmt.channelField(
        { id: message.channelId, toString: () => `<#${message.channelId}>` },
        "Channel"
      ),
      {
        name: "Deleted By",
        value: found ? `<@${found.executor.id}>` : "Author (no moderator action recorded)",
        inline: true
      },
      ...(cached && cached.createdTimestamp
        ? [{ name: "Sent", value: fmt.relativeTime(cached.createdTimestamp), inline: true }]
        : []),
      { name: "Message ID", value: fmt.code(message.id), inline: true },
      { name: "Content", value: cached ? fmt.clip(content || "No text", 1000) : NOT_AVAILABLE },
      ...(attachments.length ? [{ name: "Attachments", value: attachments.join("\n") }] : [])
    ];

    await sendActionLog({
      guild: message.guild,
      type: "delete",
      executor: found ? found.executor : client.users.cache.get(authorId) || null,
      title: cached && attachments.length && !content ? "Attachment Deleted" : "Message Deleted",
      description: `A message by <@${authorId}> was deleted in <#${message.channelId}>.`,
      fields
    });
  }
};
