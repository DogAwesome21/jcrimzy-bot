"use strict";

const truncateForEmbed = (value, maxLength = 1000) => {
  const text = String(value || "");
  if (text.length <= maxLength) return text || "None";
  return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
};

const splitPipeOptions = (raw) =>
  raw
    .split("|")
    .map((entry) => entry.trim())
    .filter(Boolean);

const createRuntimeId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;

const parseMessageLink = (link) => {
  const match = link.match(
    /^https?:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)$/
  );
  if (!match) return null;
  return {
    guildId: match[1],
    channelId: match[2],
    messageId: match[3]
  };
};

const normalizeEmojiInput = (emojiInput) => {
  const customMatch = emojiInput.match(/^<a?:\w+:(\d+)>$/);
  if (customMatch) {
    return {
      key: `id:${customMatch[1]}`,
      reactValue: customMatch[1]
    };
  }
  return {
    key: `unicode:${emojiInput}`,
    reactValue: emojiInput
  };
};

const normalizeReactionEmoji = (reaction) => {
  if (reaction.emoji.id) return `id:${reaction.emoji.id}`;
  return `unicode:${reaction.emoji.name}`;
};

module.exports = {
  truncateForEmbed,
  splitPipeOptions,
  createRuntimeId,
  parseMessageLink,
  normalizeEmojiInput,
  normalizeReactionEmoji
};
