"use strict";

const { getClient } = require("../client/instance");

const memberHasRole = (interaction, roleId) => {
  const memberRoles = interaction.member && interaction.member.roles;
  if (!memberRoles) return false;
  if (Array.isArray(memberRoles)) return memberRoles.includes(roleId);
  return Boolean(memberRoles.cache && memberRoles.cache.has(roleId));
};

const fetchUserSafe = async (id) => {
  if (!id) return null;
  try {
    return await getClient().users.fetch(id);
  } catch {
    return null;
  }
};

const userIdFromMention = (text) => {
  const match = String(text || "").match(/^<@!?(\d{15,25})>$/);
  return match ? match[1] : null;
};

module.exports = { memberHasRole, fetchUserSafe, userIdFromMention };
