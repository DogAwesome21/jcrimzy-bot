"use strict";

const { PermissionFlagsBits } = require("discord.js");
const config = require("../../config");
const { sendActionLog } = require("../../services/actionLog");
const { BoundedMap } = require("../../utils/BoundedMap");
const { truncateForEmbed } = require("../../utils/text");
const { recordCase } = require("../moderation/cases");

const INVITE_PATTERN = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-z0-9-]+)/gi;
const LINK_HOST_PATTERN = /https?:\/\/([^\s/?#<>]+)/gi;
const INVISIBLE_PATTERN = /[\u200B-\u200D\uFEFF]/g;

const NOTICE_COOLDOWN_MS = 10000;
const NOTICE_LIFETIME_MS = 6000;

const recentMessages = new BoundedMap(2000);
const lastNotice = new BoundedMap(2000);

let compiledKey = "";
let compiledPattern = null;

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const blockedWordPattern = () => {
  const words = config.automodBlockedWords;
  const key = words.join("\n");
  if (key !== compiledKey) {
    compiledKey = key;
    compiledPattern = words.length
      ? new RegExp(
          `(?<![\\p{L}\\p{N}_])(?:${[...words]
            .sort((a, b) => b.length - a.length)
            .map(escapeRegExp)
            .join("|")})(?![\\p{L}\\p{N}_])`,
          "iu"
        )
      : null;
  }
  return compiledPattern;
};

const ownInviteCode = () => {
  try {
    return new URL(config.jcrimzyInviteUrl).pathname.split("/").filter(Boolean).pop().toLowerCase();
  } catch {
    return null;
  }
};

const inChannels = (message, ids) => {
  if (!ids.length) return false;
  const channel = message.channel;
  const places = [
    message.channelId,
    channel && channel.parentId,
    channel && channel.parent && channel.parent.parentId
  ];
  return places.some((id) => id && ids.includes(id));
};

const isExempt = (message, member) => {
  if (inChannels(message, config.automodExemptChannelIds)) return true;
  if (!member) return false;
  if (message.guild.ownerId === member.id) return true;
  const protectedRoles = [
    config.ownerRoleId,
    config.managerRoleId,
    config.staffRoleId,
    ...config.sudoRoleIds,
    ...config.automodExemptRoleIds
  ];
  if (protectedRoles.some((roleId) => roleId && member.roles.cache.has(roleId))) return true;
  return member.permissions.has(PermissionFlagsBits.ManageMessages);
};

const ruleApplies = (id, message, member) => {
  if (!config[`automod${id}`]) return false;
  if (inChannels(message, config[`automod${id}ExemptChannelIds`])) return false;
  const roleIds = config[`automod${id}ExemptRoleIds`];
  return !(member && roleIds.some((roleId) => member.roles.cache.has(roleId)));
};

const bareDomain = (entry) =>
  entry
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .replace(/^www\./, "");

const allowedInviteCodes = () =>
  new Set(
    [ownInviteCode(), ...config.automodInvitesAllowed.map((entry) => entry.split("/").pop())].filter(
      Boolean
    )
  );

const hostIsAllowed = (host) =>
  config.automodLinksAllowed.some((entry) => {
    const domain = bareDomain(entry);
    return host === domain || host.endsWith(`.${domain}`);
  });

const trackSpam = (message) => {
  const now = Date.now();
  const kept = (recentMessages.get(message.author.id) || []).filter(
    (entry) => now - entry.at <= config.automodSpamWindowMs
  );
  kept.push({ id: message.id, channelId: message.channelId, at: now });
  recentMessages.set(message.author.id, kept);
  if (kept.length < config.automodSpamMessages) return null;
  recentMessages.delete(message.author.id);
  return kept;
};

const findViolation = (message, member, spamMessages) => {
  const content = (message.content || "").replace(INVISIBLE_PATTERN, "").replace(/\s+/g, " ");

  if (ruleApplies("Words", message, member)) {
    const words = blockedWordPattern();
    if (words && words.test(content)) return { id: "Words", rule: "blockedWords", label: "Blocked word" };
  }

  if (ruleApplies("Invites", message, member)) {
    const allowed = allowedInviteCodes();
    const foreign = [...content.matchAll(INVITE_PATTERN)].some(
      (match) => !allowed.has(match[1].toLowerCase())
    );
    if (foreign) return { id: "Invites", rule: "invites", label: "Invite link" };
  }

  if (ruleApplies("Links", message, member)) {
    const hosts = [...content.matchAll(LINK_HOST_PATTERN)].map((match) =>
      match[1].toLowerCase().replace(/^.*@/, "").replace(/:\d+$/, "")
    );
    if (hosts.some((host) => !hostIsAllowed(host))) {
      return { id: "Links", rule: "links", label: "Link" };
    }
  }

  if (ruleApplies("Mentions", message, member)) {
    const mentions = message.mentions.users.size + message.mentions.roles.size;
    if (mentions > config.automodMentionLimit) {
      return { id: "Mentions", rule: "mentions", label: "Too many mentions" };
    }
  }

  if (ruleApplies("Caps", message, member)) {
    const letters = content.match(/\p{L}/gu) || [];
    if (letters.length >= config.automodCapsMinLength) {
      const capitals = content.match(/\p{Lu}/gu) || [];
      if ((capitals.length / letters.length) * 100 >= config.automodCapsPercent) {
        return { id: "Caps", rule: "caps", label: "Too many capital letters" };
      }
    }
  }

  if (spamMessages) return { id: "Spam", rule: "spam", label: "Spam", spamMessages };
  return null;
};

const deleteMessages = async (message, violation) => {
  if (!violation.spamMessages) {
    await message
      .delete()
      .catch((error) => console.error("Automod could not delete a message:", error.message));
    return;
  }
  const byChannel = new Map();
  for (const entry of violation.spamMessages) {
    if (!byChannel.has(entry.channelId)) byChannel.set(entry.channelId, []);
    byChannel.get(entry.channelId).push(entry.id);
  }
  for (const [channelId, ids] of byChannel) {
    const channel = message.guild.channels.cache.get(channelId);
    if (!channel) continue;
    await channel
      .bulkDelete(ids, true)
      .catch((error) => console.error("Automod could not delete spam messages:", error.message));
  }
};

const sendNotice = async (message, violation) => {
  const now = Date.now();
  if (now - (lastNotice.get(message.author.id) || 0) < NOTICE_COOLDOWN_MS) return;
  lastNotice.set(message.author.id, now);
  const notice = await message.channel
    .send({
      content: `${message.author}, your message was removed: ${violation.label.toLowerCase()}.`,
      allowedMentions: { users: [message.author.id] }
    })
    .catch(() => null);
  if (notice) {
    setTimeout(() => notice.delete().catch(() => null), NOTICE_LIFETIME_MS).unref();
  }
};

const OUTCOME_TEXT = {
  timed_out: "Message removed, member timed out",
  removed: "Message removed",
  logged: "Logged only, the message stays"
};

const enforce = async (message, member, violation) => {
  const action = config[`automod${violation.id}Action`];
  const removeMessage = action !== "log";
  if (removeMessage) await deleteMessages(message, violation);

  const reason = `Automod: ${violation.label}`;
  const timeoutMs = config[`automod${violation.id}TimeoutMs`];
  let timedOut = false;
  if (action === "timeout" && member && member.moderatable) {
    timedOut = await member
      .timeout(timeoutMs, reason)
      .then(() => true)
      .catch((error) => {
        console.error("Automod could not time a member out:", error.message);
        return false;
      });
  }
  const outcome = timedOut ? "timed_out" : removeMessage ? "removed" : "logged";

  const botUser = message.client.user;
  const entry = recordCase({
    type: "automod",
    userId: message.author.id,
    userName: message.author.tag,
    moderatorId: botUser.id,
    moderatorName: botUser.tag,
    reason,
    source: "automod",
    rule: violation.rule,
    action: outcome,
    channelId: message.channelId,
    excerpt: message.content,
    durationMs: timedOut ? timeoutMs : undefined
  });

  await sendActionLog({
    guild: message.guild,
    type: "moderation",
    title: "Automod Action",
    description: `${message.author} broke an automod rule in ${message.channel}.`,
    executor: botUser,
    fields: [
      { name: "Member", value: `${message.author} \`${message.author.id}\``, inline: true },
      { name: "Rule", value: violation.label, inline: true },
      { name: "Action", value: OUTCOME_TEXT[outcome], inline: true },
      ...(entry ? [{ name: "Case", value: `#${entry.number}`, inline: true }] : []),
      {
        name: "Message",
        value: truncateForEmbed(message.content || "[No text content]", 1000)
      }
    ]
  });

  if (config.automodNotice && removeMessage) await sendNotice(message, violation);
};

const handleAutomodMessage = async (message) => {
  if (!config.automodEnabled || message.system) return false;
  try {
    const member =
      message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
    if (isExempt(message, member)) return false;

    const spamMessages = ruleApplies("Spam", message, member) ? trackSpam(message) : null;
    const violation = findViolation(message, member, spamMessages);
    if (!violation) return false;

    await enforce(message, member, violation);
    return true;
  } catch (error) {
    console.error("Automod failed:", error);
    return false;
  }
};

module.exports = { handleAutomodMessage };
