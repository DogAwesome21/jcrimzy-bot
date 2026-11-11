"use strict";

const { EmbedBuilder } = require("discord.js");
const { COLORS } = require("../constants/colors");
const { buildExecutorFooter } = require("./footer");

const createCoolEmbed = ({
  color = COLORS.brand,
  title,
  description,
  thumbnail,
  image,
  fields,
  user = null,
  guild = null,
  footerWhenUnknown = false
}) => {
  const embed = new EmbedBuilder().setColor(color).setTitle(title).setTimestamp();
  if (description) embed.setDescription(description);
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);
  if (fields && fields.length) embed.addFields(fields);
  if (user || footerWhenUnknown) embed.setFooter(buildExecutorFooter(user, { guild }));
  return embed;
};

module.exports = { createCoolEmbed };
