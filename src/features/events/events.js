"use strict";

const config = require("../../config/index");
const { botState, getGuildBucket } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const getGuildEventData = (guildId) => {
  const guildEvents = getGuildBucket(botState.events, guildId);
  if (!guildEvents.upcoming || typeof guildEvents.upcoming !== "object") {
    guildEvents.upcoming = null;
  }
  if (!Array.isArray(guildEvents.history)) {
    guildEvents.history = [];
  }
  return guildEvents;
};

const createEventInfoEmbed = (guildId) => {
  const guildEvents = getGuildEventData(guildId);
  const upcoming = guildEvents.upcoming;

  if (!upcoming) {
    const latest = guildEvents.history[guildEvents.history.length - 1];
    const latestLine = latest
      ? latest.winnerId
        ? `Last recorded result:\n**${latest.title}** won by <@${latest.winnerId}>`
        : `Last recorded event:\n**${latest.title}**`
      : null;
    return createCoolEmbed({
      title: "Jcrimzy Events",
      description: latestLine
        ? `No upcoming event is set.\n\n${latestLine}`
        : "No upcoming event is set yet.",
      color: COLORS.brand,
      thumbnail: config.rulesThumbnailUrl
    });
  }

  const fields = [
    { name: "Title", value: upcoming.title, inline: false },
    { name: "Starts", value: `<t:${Math.floor(upcoming.startAt / 1000)}:F>`, inline: true },
    {
      name: "Countdown",
      value: `<t:${Math.floor(upcoming.startAt / 1000)}:R>`,
      inline: true
    },
    { name: "Host", value: `<@${upcoming.hostId}>`, inline: true }
  ];

  if (upcoming.endAt) {
    fields.push({
      name: "Ends",
      value: `<t:${Math.floor(upcoming.endAt / 1000)}:F>`,
      inline: true
    });
  }

  if (upcoming.roleId) {
    fields.push({ name: "Ping Role", value: `<@&${upcoming.roleId}>`, inline: true });
  }

  return createCoolEmbed({
    title: "Upcoming Event",
    description: upcoming.description || "No extra details provided.",
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl,
    fields
  });
};

module.exports = { getGuildEventData, createEventInfoEmbed };
