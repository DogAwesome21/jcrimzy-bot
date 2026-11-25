"use strict";

const config = require("../../config");
const { buildLogEmbed } = require("../../services/actionLog");
const { findMessageDeleter } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");
const { messageCache } = require("../logging/messageCache");
const { sleep } = require("../../utils/time");

const RECIPIENT_USER_IDS = ["1252266732295422137", "1452672376478240918", "1317620675581579354"];
const EXTRA_WATCHED_ROLE_IDS = ["1503463285960478750", "1503463977932554462", "1503463189998862608", "1503463839885295797", "1503463533982257423", "1503462794509418608", "1503464391868420197", "1437107325872767087"];
const SEND_GAP_MS = 750;

const watchedRoleIds = () =>
  new Set(
    [config.ownerRoleId, config.staffRoleId, config.managerRoleId, ...EXTRA_WATCHED_ROLE_IDS].filter(
      Boolean
    )
  );

const who = (user) => (user ? `${user.username} (${fmt.code(user.id)})` : "Unknown");

const sendAlert = async (guild, options) => {
  try {
    const recipients = [...new Set(RECIPIENT_USER_IDS.map(String))];
    if (!recipients.length) return;
    const payload = { embeds: [buildLogEmbed({ guild, ...options })] };
    for (const [index, userId] of recipients.entries()) {
      if (index) await sleep(SEND_GAP_MS);
      try {
        const user = await guild.client.users.fetch(userId);
        await user.send(payload);
      } catch (error) {
        console.error(`Alert DM to ${userId} failed:`, error.message);
      }
    }
  } catch (error) {
    console.error("Alert send failed:", error);
  }
};

const alertRoleGiven = (member, addedRoleIds, found) => {
  const watched = watchedRoleIds();
  const roleIds = addedRoleIds.filter((id) => watched.has(id));
  if (!roleIds.length) return Promise.resolve();
  const roles = roleIds
    .map((id) => {
      const role = member.guild.roles.cache.get(id);
      return `${role ? role.name : "Unknown role"} (${fmt.code(id)})`;
    })
    .join("\n");
  const executor = found && found.executor;
  return sendAlert(member.guild, {
    type: "security",
    title: "Watched Role Given",
    description: `${executor ? who(executor) : "Someone"} gave a watched role to ${who(member.user)}.`,
    thumbnail: member.user.displayAvatarURL({ size: 256 }),
    executor,
    fields: [
      { name: "Role", value: roles },
      { name: "Given To", value: who(member.user), inline: true },
      { name: "Given By", value: executor ? who(executor) : "Not recorded", inline: true },
      ...(found && found.reason ? [fmt.reasonField(found.reason)] : [])
    ]
  });
};

const alertUnban = (guild, user, found) =>
  sendAlert(guild, {
    type: "unban",
    title: "Member Unbanned",
    description: `${who(user)} was unbanned.`,
    thumbnail: user.displayAvatarURL({ size: 256 }),
    executor: found && found.executor,
    fields: [
      { name: "Unbanned", value: who(user), inline: true },
      { name: "Unbanned By", value: found ? who(found.executor) : "Not recorded", inline: true },
      { name: "Reason", value: (found && found.reason) || "No reason recorded" }
    ]
  });

const alertLogDelete = async (message) => {
  const cached = messageCache.get(message.id);
  const authorId = cached ? cached.author.id : message.author ? message.author.id : null;
  const text = cached ? cached.content : message.content;
  const firstEmbed = Array.isArray(message.embeds) && message.embeds[0] ? message.embeds[0] : null;
  const preview = text || (firstEmbed && firstEmbed.title) || null;
  const guild = message.guild;
  const channel = guild.channels.cache.get(message.channelId);
  const found = await findMessageDeleter(guild, { authorId, channelId: message.channelId });
  await sendAlert(guild, {
    type: "security",
    title: "Log Channel Message Deleted",
    description: `A message was deleted in the logging channel${channel ? ` (#${channel.name})` : ""}.`,
    executor: found && found.executor,
    fields: [
      {
        name: "Deleted By",
        value: found ? who(found.executor) : "Not recorded (the author, or no audit entry)",
        inline: true
      },
      { name: "Author", value: authorId ? fmt.code(authorId) : "Not available", inline: true },
      { name: "Message ID", value: fmt.code(message.id), inline: true },
      { name: "Content", value: preview ? fmt.clip(preview, 1000) : "Not available" }
    ]
  });
};

const alertLogBulkDelete = (guild, channel, count, found) =>
  sendAlert(guild, {
    type: "security",
    title: "Log Channel Bulk Delete",
    description: `${count} messages were deleted in the logging channel (#${channel.name}).`,
    executor: found && found.executor,
    fields: [
      { name: "Deleted By", value: found ? who(found.executor) : "Not recorded", inline: true },
      { name: "Messages", value: String(count), inline: true }
    ]
  });

module.exports = { alertRoleGiven, alertUnban, alertLogDelete, alertLogBulkDelete };
