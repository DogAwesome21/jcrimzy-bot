"use strict";

const config = require("../../config/index");
const { PARTNERSHIP, ticketTypeOf } = require("./ticketRoles");

const COMMAND = "!ad";

const handlePartnershipAdMessage = async (message) => {
  if (message.content.trim().toLowerCase() !== COMMAND) return false;
  if (ticketTypeOf(message.channelId) !== PARTNERSHIP) return false;

  const roleId = config.partnershipManagerRoleId;
  const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
  const allowedRoleIds = roleId ? [roleId, ...config.sudoRoleIds] : [];
  if (!member || !allowedRoleIds.some((id) => member.roles.cache.has(id))) return false;

  try {
    const advertisement = config.serverAdvertisement;
    if (!advertisement) {
      await message.reply({
        content:
          "No server advertisement is set yet. A manager can add it in the website's Management Panel (Texts).",
        allowedMentions: { parse: [], repliedUser: false }
      });
      return true;
    }
    const content = advertisement.includes("@everyone") ? advertisement : `@everyone\n${advertisement}`;
    await message.channel.send({ content, allowedMentions: { parse: [] } });
  } catch (error) {
    console.error("Could not post the server advertisement:", error);
  }
  return true;
};

module.exports = { handlePartnershipAdMessage };
