"use strict";

const { getReactionRoleStore } = require("../../features/reactionRoles/reactionRoles");
const { normalizeReactionEmoji } = require("../../utils/text");

module.exports = {
  name: "messageReactionRemove",
  once: false,
  async execute(client, reaction, user) {
    if (user.bot) return;
    try {
      if (reaction.partial) await reaction.fetch();
      if (reaction.message.partial) await reaction.message.fetch();
    } catch {
      return;
    }

    const guild = reaction.message.guild;
    if (!guild) return;

    const guildStore = getReactionRoleStore(guild.id);
    const messageStore = guildStore[reaction.message.id];
    if (!messageStore) return;

    const key = normalizeReactionEmoji(reaction);
    const rule = messageStore[key];
    if (!rule) return;

    const member = await guild.members.fetch(user.id).catch(() => null);
    if (!member) return;

    if (rule.type === "remove") {
      await member.roles.add(rule.roleId).catch(() => null);
      return;
    }
    await member.roles.remove(rule.roleId).catch(() => null);
  }
};
