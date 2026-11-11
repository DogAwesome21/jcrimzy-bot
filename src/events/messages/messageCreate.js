"use strict";

const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const {
  createCountingBreakEmbed,
  getCountingSaveCount,
  parseCountValue,
  setCountingSaveCount
} = require("../../features/counting/counting");
const { handleAutomodMessage } = require("../../features/automod/automod");
const { handleCompromisedAccountMessage } = require("../../features/security/compromisedAccount");
const { handlePartnershipAdMessage } = require("../../features/tickets/partnershipAd");
const { stickyMessages } = require("../../features/sticky/stickyMessages");
const { getLevelFromXp, getXpData, randomXpGain } = require("../../features/xp/xp");
const { botState, saveBotState } = require("../../services/storage");
const { noteCountedNumber } = require("../../features/maintenance/dataCleanup");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  name: "messageCreate",
  once: false,
  async execute(client, message) {
    if (!message.guild || message.author.bot) return;
    if (await handleCompromisedAccountMessage(message)) return;
    if (await handleAutomodMessage(message)) return;
    if (await handlePartnershipAdMessage(message)) return;

    const sticky = stickyMessages.get(message.channel.id);
    if (sticky) {
      try {
        const oldSticky = await message.channel.messages.fetch(sticky.messageId).catch(() => null);
        if (oldSticky) {
          await oldSticky.delete().catch(() => {});
        }

        const newSticky = await message.channel.send({ content: sticky.content });
        sticky.messageId = newSticky.id;
      } catch (error) {
        console.error("Failed to repost sticky:", error);
      }
    }

    if (message.channelId === config.countingChannelId && botState.counting.enabled) {
      const parsedValue = parseCountValue(message.content);
      if (parsedValue === null) return;

      const countingMember = await message.guild.members.fetch(message.author.id).catch(() => null);
      if (countingMember && countingMember.roles.cache.has(config.countingExcludedRoleId)) {
        await message.delete().catch((error) => {
          console.error("Failed to delete a message from a counting excluded member:", error);
        });
        return;
      }

      const current = botState.counting.current;
      const expected = current + 1;

      const sameUserTwice = botState.counting.lastUserId === message.author.id;
      const wrongNumber = parsedValue !== expected;

      if (sameUserTwice || wrongNumber) {
        await message.react("❌").catch(() => null);

        const oldRecord = botState.counting.record || 0;
        const brokenValue = current;
        const nextValue = 1;

        if (brokenValue > oldRecord) {
          botState.counting.record = brokenValue;

          await message.channel
            .send(
              withBrandAssets({
                embeds: [
                  createCoolEmbed({
                    title: "🏆 New Record!",
                    color: COLORS.warning,
                    fields: [
                      { name: "Previous", value: `${oldRecord}`, inline: true },
                      { name: "New", value: `${brokenValue}`, inline: true },
                      { name: "Set by", value: `<@${botState.counting.lastUserId}>`, inline: true }
                    ]
                  })
                ]
              })
            )
            .catch(() => null);
        }

        const saves = getCountingSaveCount(message.author.id);
        let saveUsed = false;

        if (saves > 0) {
          setCountingSaveCount(message.author.id, saves - 1);
          saveUsed = true;
        } else {
          botState.counting.current = 0;
          botState.counting.lastUserId = null;
        }

        saveBotState(botState);

        await message.channel
          .send(
            withBrandAssets({
              embeds: [
                createCountingBreakEmbed({
                  userId: message.author.id,
                  attemptedValue: expected,
                  nextValue,
                  saveUsed,
                  record: botState.counting.record || 0
                })
              ]
            })
          )
          .catch(() => null);

        return;
      }

      botState.counting.history = botState.counting.history || [];

      botState.counting.history.push({
        current: botState.counting.current,
        lastUserId: botState.counting.lastUserId,
        lastMessage: botState.counting.lastMessage
      });

      if (botState.counting.history.length > 20) {
        botState.counting.history.shift();
      }

      botState.counting.current = parsedValue;
      botState.counting.lastUserId = message.author.id;
      botState.counting.lastMessage = {
        id: message.id,
        value: parsedValue,
        userId: message.author.id
      };

      if (typeof botState.counting.record !== "number") {
        botState.counting.record = 0;
      }

      noteCountedNumber();
      saveBotState(botState);

      await message.react("✅").catch(() => null);
    }

    const xpData = getXpData(message.guild.id, message.author.id);
    const now = Date.now();

    const last = xpData.lastMessageAt || 0;

    const oldLevel = getLevelFromXp(xpData.xp);

    xpData.lastMessageAt = now;
    xpData.xp += randomXpGain();

    const newLevel = getLevelFromXp(xpData.xp);

    saveBotState(botState);

    if (newLevel > oldLevel) {
      const channel = await message.guild.channels.fetch(config.levelUpChannelId).catch(() => null);

      if (channel && channel.isTextBased()) {
        await channel
          .send(
            withBrandAssets({
              content: `<@${message.author.id}>`,
              embeds: [
                createCoolEmbed({
                  title: "Level Up!",
                  description: `<@${message.author.id}> reached **Level ${newLevel}**.`,
                  color: COLORS.brand,
                  thumbnail: message.author.displayAvatarURL({ size: 256 }),
                  fields: [{ name: "Total XP", value: `${xpData.xp}`, inline: true }]
                })
              ],
              allowedMentions: { users: [message.author.id] }
            })
          )
          .catch(() => null);
      }
    }
  }
};
