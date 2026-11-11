"use strict";

const config = require("../../config");

const PROTECTED_SETTINGS = new Set(["ownerRoleId", "managerRoleId"]);

const getAccessLevel = async (guild, userId) => {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    return { ownerLevel: false, manager: false, staff: false, canManage: false, canModerate: false };
  }

  const roles = member.roles.cache;
  const ownerLevel = member.id === guild.ownerId || roles.has(config.ownerRoleId);
  const manager = roles.has(config.managerRoleId);
  const staff = roles.has(config.staffRoleId);
  return {
    ownerLevel,
    manager,
    staff,
    canManage: ownerLevel || manager,
    canModerate: ownerLevel || manager || staff,
    user: member.user
  };
};

const canEditSetting = (level, key) => !PROTECTED_SETTINGS.has(key) || level.ownerLevel;

module.exports = { PROTECTED_SETTINGS, getAccessLevel, canEditSetting };
