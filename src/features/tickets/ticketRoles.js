"use strict";

const config = require("../../config/index");
const { ticketState } = require("../../services/storage");
const { memberHasRole } = require("../../utils/discord");

const PARTNERSHIP = "partnership";

const sudoRolesIn = (guild) => config.sudoRoleIds.filter((id) => guild.roles.cache.has(id));

const resolveTicketRoles = async (guild, ticketType) => {
  const partnershipRoleId = config.partnershipManagerRoleId;
  if (ticketType === PARTNERSHIP && partnershipRoleId) {
    const role =
      guild.roles.cache.get(partnershipRoleId) ||
      (await guild.roles.fetch(partnershipRoleId).catch(() => null));
    if (role) {
      return {
        access: [...new Set([partnershipRoleId, ...sudoRolesIn(guild)])],
        ping: partnershipRoleId,
        restricted: true
      };
    }
    console.warn(
      `The Partnership manager role (${partnershipRoleId}) was not found in the server; ` +
        "partnership tickets use the normal staff roles until it is fixed on the website management panel."
    );
  }
  return {
    access: [...new Set([config.staffRoleId, ...sudoRolesIn(guild)])],
    ping: config.ticketsSupportRoleId,
    restricted: false
  };
};

const ticketTypeOf = (channelId) => {
  const meta = ticketState.tickets[channelId];
  return meta ? meta.ticketType : null;
};

const canHandleTicket = (interaction, channelId = interaction.channelId) => {
  if (memberHasRole(interaction, config.staffRoleId)) return true;
  return Boolean(
    ticketTypeOf(channelId) === PARTNERSHIP &&
    config.partnershipManagerRoleId &&
    memberHasRole(interaction, config.partnershipManagerRoleId)
  );
};

module.exports = { PARTNERSHIP, resolveTicketRoles, ticketTypeOf, canHandleTicket };
