"use strict";

const { ChannelType } = require("discord.js");
const config = require("../../config");
const settings = require("../../config/settings");
const cases = require("../../features/moderation/cases");
const presence = require("../presence");
const settingsService = require("../settingsService");
const { fetchUserSafe } = require("../../utils/discord");
const { PROTECTED_SETTINGS } = require("./access");

const MAX_PUBLISHED_CASES = 300;

const MAX_CASES_BYTES = 900000;

const TEXT_CHANNEL_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
const PICKER_TYPES = new Set(["role", "roleList", "channel", "channelList", "category", "user", "userList"]);

const nameFor = async (guild, definition, id) => {
  if (!id) return null;
  if (definition.type === "role" || definition.type === "roleList") {
    const role = guild.roles.cache.get(id);
    return role ? role.name : null;
  }
  if (definition.type.startsWith("channel") || definition.type === "category") {
    const channel = guild.channels.cache.get(id);
    return channel ? channel.name : null;
  }
  const user = await fetchUserSafe(id);
  return user ? user.tag : null;
};

const describeSetting = async (guild, definition) => {
  const { value, source } = settingsService.describe(definition.key);
  let labels = null;
  if (PICKER_TYPES.has(definition.type)) {
    const ids = Array.isArray(value) ? value : [value];
    labels = await Promise.all(ids.map((id) => nameFor(guild, definition, id)));
  }
  return {
    key: definition.key,
    label: definition.label,
    section: definition.section,
    group: definition.group || null,
    type: definition.type,
    description: definition.description,
    value: value === undefined ? null : value,
    labels,
    source,
    protected: PROTECTED_SETTINGS.has(definition.key),
    danger: Boolean(definition.danger),
    ...(definition.type === "number" ? { min: definition.min, max: definition.max } : {}),
    ...(definition.type === "select" ? { options: definition.options } : {}),
    ...(definition.type === "longText" ? { max: definition.max } : {})
  };
};

const buildGuildLists = (guild) => {
  const roles = [...guild.roles.cache.values()]
    .filter((role) => role.id !== guild.id && !role.managed)
    .sort((a, b) => b.position - a.position)
    .map((role) => ({ id: role.id, name: role.name, color: role.hexColor }));

  const channels = [...guild.channels.cache.values()]
    .filter((channel) => TEXT_CHANNEL_TYPES.has(channel.type))
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((channel) => ({ id: channel.id, name: channel.name, parentId: channel.parentId }));

  const categories = [...guild.channels.cache.values()]
    .filter((channel) => channel.type === ChannelType.GuildCategory)
    .sort((a, b) => a.rawPosition - b.rawPosition)
    .map((channel) => ({ id: channel.id, name: channel.name }));

  return { roles, channels, categories };
};

const buildSnapshot = async (client, guild) => {
  const saved = presence.getPresenceSettings();
  return {
    version: 1,
    updatedAt: Date.now(),
    bot: { id: client.user.id, tag: client.user.tag },
    guild: { id: guild.id, name: guild.name, ownerId: guild.ownerId },
    access: {
      ownerRoleId: config.ownerRoleId,
      managerRoleId: config.managerRoleId,
      staffRoleId: config.staffRoleId
    },
    sections: settings.SECTIONS,
    settings: await Promise.all(
      settings.DEFINITIONS.map((definition) => describeSetting(guild, definition))
    ),
    presence: {
      ...saved,
      statuses: presence.STATUSES,
      activityTypes: presence.ACTIVITY_TYPES.map(({ value, label }) => ({ value, label })),
      maxActivityLength: presence.MAX_ACTIVITY_LENGTH
    },
    bio: presence.getBio(),
    maxBioLength: presence.MAX_BIO_LENGTH,
    ...buildGuildLists(guild)
  };
};

const buildCasesSnapshot = () => {
  let list = cases.recentCases(MAX_PUBLISHED_CASES);
  const build = () => ({ version: 1, updatedAt: Date.now(), total: cases.totalCases(), cases: list });
  let payload = build();
  while (list.length > 20 && JSON.stringify(payload).length > MAX_CASES_BYTES) {
    list = list.slice(0, Math.floor(list.length * 0.8));
    payload = build();
  }
  return payload;
};

module.exports = { buildSnapshot, buildCasesSnapshot };
