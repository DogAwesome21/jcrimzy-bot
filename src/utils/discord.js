"use strict";

const { getClient } = require("../client/instance");
const config = require("../config");

const memberRoleIds = (member) => {
  const memberRoles = member && member.roles;
  if (!memberRoles) return [];
  if (Array.isArray(memberRoles)) return memberRoles;
  return memberRoles.cache ? [...memberRoles.cache.keys()] : [];
};

const memberHasRole = (interaction, roleId) => {
  const held = memberRoleIds(interaction.member);
  return held.includes(roleId) || config.sudoRoleIds.some((sudoId) => held.includes(sudoId));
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
