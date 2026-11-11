"use strict";

const path = require("node:path");
const { AttachmentBuilder } = require("discord.js");

const BRAND_ICON_FILE_NAME = "jcrimzyeventsicon.png";
const BRAND_BANNER_FILE_NAME = "jcrimzyeventsbanner.png";

const BRAND_ICON_ATTACHMENT_URL = `attachment://${BRAND_ICON_FILE_NAME}`;
const BRAND_BANNER_ATTACHMENT_URL = `attachment://${BRAND_BANNER_FILE_NAME}`;

const BRAND_ICON_FILE_PATH = path.join(__dirname, BRAND_ICON_FILE_NAME);
const BRAND_BANNER_FILE_PATH = path.join(__dirname, BRAND_BANNER_FILE_NAME);

const getEmbedData = (embed) => {
  if (!embed) return null;
  return typeof embed.toJSON === "function" ? embed.toJSON() : embed;
};

const payloadNeedsBrandAsset = (payload, assetUrl, location) => {
  const embeds = Array.isArray(payload?.embeds) ? payload.embeds : [];
  return embeds.some((embed) => {
    const data = getEmbedData(embed);
    return data && data[location] && data[location].url === assetUrl;
  });
};

const createBrandFile = (filePath, fileName) => new AttachmentBuilder(filePath, { name: fileName });

const fileMatchesName = (file, fileName) => {
  if (!file || !fileName) return false;
  if (typeof file.name === "string" && file.name === fileName) return true;
  if (typeof file.attachment === "string" && path.basename(file.attachment) === fileName) return true;
  return false;
};

const sourceHasAttachment = (source, fileName) => {
  if (!source || !fileName) return false;
  if (Array.isArray(source.files) && source.files.some((file) => fileMatchesName(file, fileName))) {
    return true;
  }

  const attachments = source.attachments;
  if (attachments && typeof attachments.some === "function") {
    return attachments.some((attachment) => attachment?.name === fileName);
  }

  return false;
};

const withBrandAssets = (payload, existingAttachmentSource = null) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }

  const files = Array.isArray(payload.files) ? [...payload.files] : [];
  const needsIcon =
    payloadNeedsBrandAsset(payload, BRAND_ICON_ATTACHMENT_URL, "thumbnail") ||
    payloadNeedsBrandAsset(payload, BRAND_ICON_ATTACHMENT_URL, "image");
  const needsBanner =
    payloadNeedsBrandAsset(payload, BRAND_BANNER_ATTACHMENT_URL, "thumbnail") ||
    payloadNeedsBrandAsset(payload, BRAND_BANNER_ATTACHMENT_URL, "image");

  if (needsIcon && !sourceHasAttachment({ files }, BRAND_ICON_FILE_NAME) && !sourceHasAttachment(existingAttachmentSource, BRAND_ICON_FILE_NAME)) {
    files.push(createBrandFile(BRAND_ICON_FILE_PATH, BRAND_ICON_FILE_NAME));
  }

  if (needsBanner && !sourceHasAttachment({ files }, BRAND_BANNER_FILE_NAME) && !sourceHasAttachment(existingAttachmentSource, BRAND_BANNER_FILE_NAME)) {
    files.push(createBrandFile(BRAND_BANNER_FILE_PATH, BRAND_BANNER_FILE_NAME));
  }

  if (!files.length) return payload;
  return { ...payload, files };
};

const patchInteractionBranding = (interaction) => {
  if (!interaction || interaction.__brandAssetsPatched) return interaction;

  for (const methodName of ["reply", "editReply", "followUp", "update"]) {
    if (typeof interaction[methodName] !== "function") continue;
    const original = interaction[methodName].bind(interaction);
    interaction[methodName] = (...args) => {
      if (args.length) {
        const existingAttachmentSource =
          methodName === "update" || methodName === "editReply" ? interaction.message : null;
        args[0] = withBrandAssets(args[0], existingAttachmentSource);
      }
      return original(...args);
    };
  }

  interaction.__brandAssetsPatched = true;
  return interaction;
};

module.exports = {
  BRAND_ICON_ATTACHMENT_URL,
  BRAND_BANNER_ATTACHMENT_URL,
  withBrandAssets,
  patchInteractionBranding
};
