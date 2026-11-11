"use strict";

const { EmbedBuilder } = require("discord.js");
const { botState } = require("../../services/storage");
const { COLORS } = require("../../constants/colors");

const parseCountValue = (content) => {
  const trimmed = content.trim();
  if (!trimmed) return null;
  if (/[a-z]/i.test(trimmed)) return null;

  const sanitized = trimmed.replace(/=+$/g, "").trim();
  if (!sanitized) return null;
  if (!/^[0-9+\-*/().\s]+$/.test(sanitized)) return null;
  if (!/[0-9]/.test(sanitized)) return null;

  try {
    const value = Function(`"use strict"; return (${sanitized});`)();
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null;
    return value;
  } catch {
    return null;
  }
};

const createCountingBreakEmbed = ({ userId, attemptedValue, nextValue, saveUsed, record = 0 }) => {
  const embed = new EmbedBuilder()
    .setColor(COLORS.danger)
    .setTitle("Counting Broken")
    .setDescription(
      `<@${userId}> ruined it at **${attemptedValue}**. Next number is **${nextValue}**.`
    )
    .setTimestamp();

  embed.addFields(
    {
      name: "Result",
      value: saveUsed ? "A save was used. Count continues." : "No saves left. Count was reset."
    },
    {
      name: "Current record",
      value: `${record}`,
      inline: true
    }
  );

  return embed;
};

const getCountingSaveCount = (userId) => {
  if (!botState.counting.saves[userId]) botState.counting.saves[userId] = 0;
  return botState.counting.saves[userId];
};

const setCountingSaveCount = (userId, value) => {
  botState.counting.saves[userId] = Math.max(0, value);
};

module.exports = {
  parseCountValue,
  createCountingBreakEmbed,
  getCountingSaveCount,
  setCountingSaveCount
};
