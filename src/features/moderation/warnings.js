"use strict";

const { PermissionFlagsBits } = require("discord.js");
const config = require("../../config/index");
const { botState, getGuildBucket } = require("../../services/storage");

const getMemberWarningCount = (guildId, userId) => {
  const guildWarnings = getGuildBucket(botState.warnings, guildId);
  if (!guildWarnings[userId]) guildWarnings[userId] = 0;
  return guildWarnings[userId];
};

const setMemberWarningCount = (guildId, userId, value) => {
  const guildWarnings = getGuildBucket(botState.warnings, guildId);
  guildWarnings[userId] = value;
};

const fetchRoleSafe = async (guild, roleId) => {
  if (!roleId) return null;
  return guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
};

const canManageRole = (botMember, guild, role) =>
  Boolean(
    role &&
      !role.managed &&
      role.id !== guild.roles.everyone.id &&
      botMember.roles.highest.comparePositionTo(role) > 0
  );

const applyWarnStrikeRoles = async (guild, userId, warnCount, moderatorTag) => {
  if (warnCount >= 3) {
    return "3rd strike reached (ban prompt sent)";
  }

  const member =
    guild.members.cache.get(userId) || (await guild.members.fetch(userId).catch(() => null));
  if (!member) {
    return "Member not in server (no role changed)";
  }

  const botMember = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return "Missing Manage Roles permission";
  }

  const strike1Id = config.strike1RoleId;
  const strike2Id = config.strike2RoleId;

  if (warnCount === 1) {
    const strike1Role = await fetchRoleSafe(guild, strike1Id);
    if (!canManageRole(botMember, guild, strike1Role)) {
      return strike1Role
        ? "Cannot assign Strike 1 role (move my role higher)"
        : "Strike 1 role not found";
    }
    if (member.roles.cache.has(strike1Role.id)) {
      return `<@&${strike1Role.id}> (already held)`;
    }
    try {
      await member.roles.add(strike1Role.id, `Strike 1 warning by ${moderatorTag}`);
      return `<@&${strike1Role.id}> assigned`;
    } catch {
      return "Failed to assign Strike 1 role";
    }
  }

  if (warnCount === 2) {
    const notes = [];
    if (strike1Id && strike1Id !== strike2Id && member.roles.cache.has(strike1Id)) {
      const strike1Role = await fetchRoleSafe(guild, strike1Id);
      if (canManageRole(botMember, guild, strike1Role)) {
        try {
          await member.roles.remove(strike1Role.id, `Upgraded to Strike 2 by ${moderatorTag}`);
          notes.push(`removed <@&${strike1Role.id}>`);
        } catch {
          notes.push(`failed to remove <@&${strike1Role.id}>`);
        }
      } else {
        notes.push("could not remove Strike 1 role");
      }
    }

    const strike2Role = await fetchRoleSafe(guild, strike2Id);
    if (!canManageRole(botMember, guild, strike2Role)) {
      notes.unshift(
        strike2Role
          ? "cannot assign Strike 2 role (move my role higher)"
          : "Strike 2 role not found"
      );
      return notes.join(", ");
    }

    if (member.roles.cache.has(strike2Role.id)) {
      notes.unshift(`<@&${strike2Role.id}> (already held)`);
    } else {
      try {
        await member.roles.add(strike2Role.id, `Strike 2 warning by ${moderatorTag}`);
        notes.unshift(`<@&${strike2Role.id}> assigned`);
      } catch {
        notes.unshift("failed to assign Strike 2 role");
      }
    }

    return notes.join(", ");
  }

  return "None";
};

const clearWarnStrikeRoles = async (guild, userId, moderatorTag) => {
  const strikeIds = [...new Set([config.strike1RoleId, config.strike2RoleId].filter(Boolean))];
  if (!strikeIds.length) {
    return "No strike roles configured";
  }

  const member =
    guild.members.cache.get(userId) || (await guild.members.fetch(userId).catch(() => null));
  if (!member) {
    return "Member not in server";
  }

  const heldIds = strikeIds.filter((roleId) => member.roles.cache.has(roleId));
  if (!heldIds.length) {
    return "No strike roles held";
  }

  const botMember = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return "Missing Manage Roles permission";
  }

  const removed = [];
  const failed = [];

  for (const roleId of heldIds) {
    const role = await fetchRoleSafe(guild, roleId);
    if (canManageRole(botMember, guild, role)) {
      try {
        await member.roles.remove(role.id, `Warnings cleared by ${moderatorTag}`);
        removed.push(`<@&${role.id}>`);
      } catch {
        failed.push(`<@&${role.id}>`);
      }
    } else {
      failed.push(`<@&${roleId}>`);
    }
  }

  const parts = [];
  if (removed.length) parts.push(`removed ${removed.join(", ")}`);
  if (failed.length) parts.push(`could not remove ${failed.join(", ")}`);
  return parts.join("; ");
};

const checkBanTargetEligibility = async (guild, moderatorMember, targetUserId) => {
  const botMember = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.BanMembers)) {
    return "I need the **Ban Members** permission to ban this user.";
  }

  if (targetUserId === moderatorMember.id) {
    return "You cannot ban yourself.";
  }
  if (targetUserId === botMember.id) {
    return "I cannot ban myself.";
  }
  if (targetUserId === guild.ownerId) {
    return "The server owner cannot be banned.";
  }

  const targetMember =
    guild.members.cache.get(targetUserId) ||
    (await guild.members.fetch(targetUserId).catch(() => null));

  if (targetMember) {
    if (!targetMember.bannable) {
      return "I cannot ban that member because my highest role is not above theirs.";
    }
    if (
      moderatorMember.id !== guild.ownerId &&
      moderatorMember.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0
    ) {
      return "You cannot ban a member whose highest role is equal to or above yours.";
    }
  }

  return null;
};

module.exports = {
  getMemberWarningCount,
  setMemberWarningCount,
  applyWarnStrikeRoles,
  clearWarnStrikeRoles,
  checkBanTargetEligibility
};
