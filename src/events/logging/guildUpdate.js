"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");

const VERIFICATION = ["None", "Low", "Medium", "High", "Very high"];
const CONTENT_FILTER = ["Disabled", "Members without roles", "All members"];
const NOTIFICATIONS = ["All messages", "Only mentions"];
const MFA = ["Not required", "Required for moderators"];

const channelText = (id) => (id ? `<#${id}>` : "None");
const text = (value) =>
  value === null || value === undefined || value === "" ? "None" : String(value);
const named = (list) => (value) => list[value] || String(value);
const minutes = (seconds) => (seconds ? fmt.describeDuration(seconds * 1000) : "None");

const WATCHED = [
  ["Name", (g) => g.name, text],
  ["Description", (g) => g.description, text],
  ["Owner", (g) => g.ownerId, (id) => (id ? `<@${id}>` : "None")],
  ["Verification level", (g) => g.verificationLevel, named(VERIFICATION)],
  ["Explicit content filter", (g) => g.explicitContentFilter, named(CONTENT_FILTER)],
  ["Default notifications", (g) => g.defaultMessageNotifications, named(NOTIFICATIONS)],
  ["2FA for moderators", (g) => g.mfaLevel, named(MFA)],
  ["System messages channel", (g) => g.systemChannelId, channelText],
  ["Rules channel", (g) => g.rulesChannelId, channelText],
  ["Moderator updates channel", (g) => g.publicUpdatesChannelId, channelText],
  ["AFK channel", (g) => g.afkChannelId, channelText],
  ["AFK timeout", (g) => g.afkTimeout, minutes],
  ["Vanity URL", (g) => g.vanityURLCode, (code) => (code ? `discord.gg/${code}` : "None")],
  ["Preferred language", (g) => g.preferredLocale, text],
  ["Boost level", (g) => g.premiumTier, (tier) => `Level ${tier}`]
];

module.exports = {
  name: "guildUpdate",
  once: false,
  async execute(client, oldGuild, newGuild) {
    const fields = [];
    for (const [label, read, show] of WATCHED) {
      const before = read(oldGuild);
      const after = read(newGuild);
      if (before !== after) fields.push({ name: label, value: `${show(before)} → ${show(after)}` });
    }

    const iconChanged = oldGuild.icon !== newGuild.icon;
    const bannerChanged = oldGuild.banner !== newGuild.banner;
    const splashChanged = oldGuild.splash !== newGuild.splash;
    if (iconChanged) fields.push({ name: "Icon", value: "Changed (shown as the thumbnail)" });
    if (bannerChanged) fields.push({ name: "Banner", value: "Changed (shown below)" });
    if (splashChanged) fields.push({ name: "Invite splash", value: "Changed" });
    if (!fields.length) return;

    const found = await findAuditExecutor(newGuild, {
      types: AuditLogEvent.GuildUpdate,
      targetId: newGuild.id
    });

    await sendActionLog({
      guild: newGuild,
      type: "update",
      executor: found && found.executor,
      title: "Server Updated",
      description: `The server settings were changed (${fields.length} change${fields.length === 1 ? "" : "s"}).`,
      thumbnail: iconChanged ? newGuild.iconURL({ size: 256 }) || undefined : undefined,
      image: bannerChanged ? newGuild.bannerURL({ size: 1024 }) || undefined : undefined,
      fields: [...fields, ...(found && found.reason ? [fmt.reasonField(found.reason)] : [])]
    });
  }
};
