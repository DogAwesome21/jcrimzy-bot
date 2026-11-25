"use strict";

const { AttachmentBuilder, AuditLogEvent } = require("discord.js");
const config = require("../../config");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");
const { messageCache } = require("../../features/logging/messageCache");
const { alertLogBulkDelete } = require("../../features/alerts/alerts");

const MAX_TRANSCRIPT_BYTES = 400000;

module.exports = {
  name: "messageDeleteBulk",
  once: false,
  async execute(client, messages, channel) {
    const first = messages.first();
    const guild = (channel && channel.guild) || (first && first.guild);
    if (!guild) return;
    const where = channel || first.channel;

    const recorded = [];
    for (const id of messages.keys()) {
      const entry = messageCache.get(id);
      if (entry) recorded.push(entry);
      messageCache.delete(id);
    }
    recorded.sort((a, b) => (a.createdTimestamp || 0) - (b.createdTimestamp || 0));

    const authors = new Map();
    for (const entry of recorded) {
      authors.set(entry.author.id, (authors.get(entry.author.id) || 0) + 1);
    }
    const topAuthors = [...authors.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id, count]) => `<@${id}> x${count}`)
      .join("\n");

    let transcript = recorded
      .map((entry) => {
        const when = entry.createdTimestamp
          ? new Date(entry.createdTimestamp).toISOString()
          : "unknown time";
        const files =
          entry.attachments && entry.attachments.length ? ` [${entry.attachments.join(" ")}]` : "";
        return `[${when}] ${entry.author.tag} (${entry.author.id}): ${entry.content || ""}${files}`;
      })
      .join("\n");
    if (Buffer.byteLength(transcript) > MAX_TRANSCRIPT_BYTES) {
      transcript = `${transcript.slice(0, MAX_TRANSCRIPT_BYTES)}\n[transcript cut off]`;
    }

    const found = await findAuditExecutor(guild, {
      types: AuditLogEvent.MessageBulkDelete,
      maxAgeMs: 10000
    });

    if (where.id === config.moderationLogChannelId) {
      alertLogBulkDelete(guild, where, messages.size, found);
    }

    await sendActionLog({
      guild,
      type: "delete",
      executor: found && found.executor,
      title: "Bulk Message Delete",
      description: `${messages.size} messages were deleted in ${where}.`,
      fields: [
        fmt.channelField(where),
        { name: "Deleted", value: String(messages.size), inline: true },
        {
          name: "Recorded by the bot",
          value: `${recorded.length} of ${messages.size}`,
          inline: true
        },
        ...(topAuthors ? [{ name: "Authors", value: topAuthors }] : [])
      ],
      files: transcript
        ? [
            new AttachmentBuilder(Buffer.from(transcript), {
              name: `deleted-messages-${where.id}.txt`
            })
          ]
        : []
    });
  }
};
