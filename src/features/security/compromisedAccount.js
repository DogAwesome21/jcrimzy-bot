"use strict";

const { PermissionFlagsBits } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { SERVER_WIDE_PURGE_WINDOW_MS } = require("../../constants/index");
const { createJoinBackRow } = require("../dmbot/dmbot");
const { recordCase } = require("../moderation/cases");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { truncateForEmbed } = require("../../utils/text");
const { COLORS } = require("../../constants/colors");

const compromisedKickInProgress = new Set();

const createCompromisedAccountEmbed = (guildName) =>
  createCoolEmbed({
    title: "Account Safety Notice",
    description:
      `You have been removed from **${guildName}** because activity from your account matched a restricted security channel trigger.\n\n` +
      "We believe your account may be compromised. Please secure your Discord account before returning.",
    color: COLORS.danger,
    thumbnail: config.rulesThumbnailUrl,
    image: config.welcomeBannerUrl,
    fields: [
      {
        name: "How to rejoin",
        value: `[Join Jcrimzy Events again](${config.jcrimzyInviteUrl})`
      },
      {
        name: "Recommended steps",
        value: "Change your password, enable 2FA, and remove any suspicious connected apps."
      }
    ]
  }).setFooter({ text: "Jcrimzy Events Security" });

const getGuildTextBasedChannels = async (guild) => {
  const channels = new Map();

  guild.channels.cache.forEach((channel) => {
    if (channel && typeof channel.isTextBased === "function" && channel.isTextBased()) {
      channels.set(channel.id, channel);
    }
  });

  const activeThreads = await guild.channels.fetchActiveThreads().catch(() => null);
  if (activeThreads) {
    activeThreads.threads.forEach((thread) => channels.set(thread.id, thread));
  }

  return [...channels.values()];
};

const purgeUserMessagesInChannel = async (channel, userId, cutoffTimestamp) => {
  let deletedCount = 0;
  let before;

  while (true) {
    const options = { limit: 100 };
    if (before) options.before = before;

    const batch = await channel.messages.fetch(options).catch(() => null);
    if (!batch || !batch.size) break;

    const toDelete = batch.filter(
      (message) => message.author.id === userId && message.createdTimestamp >= cutoffTimestamp
    );

    if (toDelete.size) {
      const deleted = await channel.bulkDelete(toDelete, true).catch((error) => {
        console.error(
          `Server-wide purge bulkDelete failed in #${channel.name || channel.id}:`,
          error
        );
        return null;
      });
      if (deleted) deletedCount += deleted.size;
    }

    const oldestInBatch = batch.last();
    before = oldestInBatch.id;

    if (batch.size < 100 || oldestInBatch.createdTimestamp < cutoffTimestamp) break;
  }

  return deletedCount;
};

const purgeUserMessagesAcrossGuild = async (
  guild,
  userId,
  windowMs = SERVER_WIDE_PURGE_WINDOW_MS
) => {
  const cutoffTimestamp = Date.now() - windowMs;
  const channels = await getGuildTextBasedChannels(guild);
  const botMember = guild.members.me;

  let totalDeleted = 0;
  let channelsAffected = 0;

  for (const channel of channels) {
    const permissions =
      botMember && channel.permissionsFor ? channel.permissionsFor(botMember) : null;
    if (
      permissions &&
      (!permissions.has(PermissionFlagsBits.ViewChannel) ||
        !permissions.has(PermissionFlagsBits.ManageMessages))
    ) {
      continue;
    }

    const deleted = await purgeUserMessagesInChannel(channel, userId, cutoffTimestamp).catch(
      (error) => {
        console.error(`Server-wide purge failed in #${channel.name || channel.id}:`, error);
        return 0;
      }
    );

    if (deleted > 0) {
      totalDeleted += deleted;
      channelsAffected += 1;
    }
  }

  return { totalDeleted, channelsAffected };
};

const handleCompromisedAccountMessage = async (message) => {
  if (message.channelId !== config.compromisedAccountChannelId) return false;
  if (compromisedKickInProgress.has(message.author.id)) return true;
  compromisedKickInProgress.add(message.author.id);

  try {
    const member =
      message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
    const botMember = message.guild.members.me || (await message.guild.members.fetchMe());
    let dmSent = false;
    let kickSucceeded = false;
    let messageDeleted = false;
    let failureReason = null;

    if (!member) {
      failureReason = "Member was no longer in the server.";
    } else {
      dmSent = await member
        .send(
          withBrandAssets({
            embeds: [createCompromisedAccountEmbed(message.guild.name)],
            components: [createJoinBackRow()]
          })
        )
        .then(() => true)
        .catch((error) => {
          console.error("Compromised account DM failed:", error);
          return false;
        });

      if (!botMember.permissions.has(PermissionFlagsBits.KickMembers)) {
        failureReason = "Bot is missing the Kick Members permission.";
      } else if (!member.kickable) {
        failureReason = "Member is not kickable by the bot.";
      } else {
        await member.kick(`Security trigger in #${message.channel.name}`);
        kickSucceeded = true;
        recordCase({
          type: "kick",
          userId: member.id,
          userName: member.user.tag,
          moderatorId: message.client.user.id,
          moderatorName: message.client.user.tag,
          reason: `Security trap triggered in #${message.channel.name}`,
          source: "security"
        });
        botState.security.compromisedKicks = (botState.security.compromisedKicks || 0) + 1;
        saveBotState(botState);
      }
    }

    messageDeleted = await message
      .delete()
      .then(() => true)
      .catch((error) => {
        console.error("Compromised account trigger message delete failed:", error);
        return false;
      });

    const { totalDeleted: purgedMessageCount, channelsAffected: purgedChannelCount } =
      await purgeUserMessagesAcrossGuild(message.guild, message.author.id).catch((error) => {
        console.error("Server-wide compromised account purge failed:", error);
        return { totalDeleted: 0, channelsAffected: 0 };
      });

    await sendActionLog({
      guild: message.guild,
      executor: message.author,
      type: kickSucceeded ? "security" : "warning",
      title: kickSucceeded ? "Security Kick Triggered" : "Security Kick Failed",
      description: `${message.author} sent a message in <#${config.compromisedAccountChannelId}>.`,
      fields: [
        { name: "User", value: `${message.author.tag} (${message.author.id})`, inline: false },
        { name: "DM Sent", value: dmSent ? "Yes" : "No", inline: true },
        { name: "Kicked", value: kickSucceeded ? "Yes" : "No", inline: true },
        { name: "Message Deleted", value: messageDeleted ? "Yes" : "No", inline: true },
        {
          name: "Messages Purged (24h, server-wide)",
          value: `${purgedMessageCount}`,
          inline: true
        },
        { name: "Channels Affected", value: `${purgedChannelCount}`, inline: true },
        {
          name: "Message",
          value: truncateForEmbed(message.content || "[No text content]", 1000),
          inline: false
        },
        ...(failureReason ? [{ name: "Failure Reason", value: failureReason, inline: false }] : [])
      ]
    });
  } catch (error) {
    console.error("Compromised account kick flow failed:", error);
    await sendActionLog({
      guild: message.guild,
      executor: message.author,
      type: "warning",
      title: "Security Kick Error",
      description: `${message.author} triggered <#${config.compromisedAccountChannelId}>, but the flow failed.`,
      fields: [{ name: "Error", value: truncateForEmbed(error?.message || String(error), 1000) }]
    });
  } finally {
    compromisedKickInProgress.delete(message.author.id);
  }

  return true;
};

module.exports = {
  compromisedKickInProgress,
  createCompromisedAccountEmbed,
  getGuildTextBasedChannels,
  purgeUserMessagesInChannel,
  purgeUserMessagesAcrossGuild,
  handleCompromisedAccountMessage
};
