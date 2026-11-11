"use strict";

const { withBrandAssets } = require("../../brand-assets");
const config = require("../config/index");
const { LOG_TYPES } = require("../constants/logTypes");
const { createCoolEmbed } = require("../utils/embeds");
const { truncateForEmbed } = require("../utils/text");

const MAX_FIELDS = 25;

const sanitizeFields = (fields) =>
  (Array.isArray(fields) ? fields : [])
    .filter(Boolean)
    .slice(0, MAX_FIELDS)
    .map((field) => ({
      name: truncateForEmbed(field.name, 256),
      value: truncateForEmbed(field.value, 1024),
      inline: Boolean(field.inline)
    }));

const buildLogEmbed = ({
  guild = null,
  type = "info",
  title,
  description,
  color,
  fields = [],
  thumbnail,
  image,
  executor = null
}) => {
  const logType = LOG_TYPES[type] || LOG_TYPES.info;
  return createCoolEmbed({
    color: color ?? logType.color,
    title: truncateForEmbed(`${logType.emoji} ${title}`, 256),
    description: description ? truncateForEmbed(description, 4000) : undefined,
    thumbnail,
    image,
    fields: sanitizeFields(fields),
    user: executor,
    guild,
    footerWhenUnknown: true
  });
};

const sendActionLog = async (options) => {
  try {
    const { guild } = options;
    if (!guild) return;
    const channel = await guild.channels.fetch(config.moderationLogChannelId);
    if (!channel || !channel.isTextBased()) return;

    await channel.send(
      withBrandAssets({ embeds: [buildLogEmbed(options)], files: options.files || [] })
    );
  } catch (error) {
    console.error("Action log send failed:", error);
  }
};

module.exports = { sendActionLog, buildLogEmbed, sanitizeFields };
