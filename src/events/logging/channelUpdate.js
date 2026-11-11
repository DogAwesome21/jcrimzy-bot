"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor } = require("../../services/auditLog");

module.exports = {
  name: "channelUpdate",
  once: false,
  async execute(client, oldChannel, newChannel) {
    if (!newChannel.guild) return;

    const changes = [];

    if (oldChannel.name !== newChannel.name) {
      changes.push(`Name: "${oldChannel.name}" → "${newChannel.name}"`);
    }

    if (oldChannel.topic !== newChannel.topic) {
      changes.push(
        `Topic:\n` + `Old: ${oldChannel.topic || "None"}\n` + `New: ${newChannel.topic || "None"}`
      );
    }

    if (oldChannel.nsfw !== newChannel.nsfw) {
      changes.push(`NSFW: ${oldChannel.nsfw} → ${newChannel.nsfw}`);
    }

    if (oldChannel.bitrate !== newChannel.bitrate) {
      changes.push(`Bitrate: ${oldChannel.bitrate} → ${newChannel.bitrate}`);
    }

    if (oldChannel.userLimit !== newChannel.userLimit) {
      changes.push(`User limit: ${oldChannel.userLimit} → ${newChannel.userLimit}`);
    }

    const resolveTargetName = async (id, guild) => {
      if (id === guild.id) return "@everyone";

      const role = guild.roles.cache.get(id);
      if (role) return `<@&${role.id}>`;

      const memberCached = guild.members.cache.get(id);
      if (memberCached) return `<@${memberCached.user.id}>`;

      try {
        const member = await guild.members.fetch(id);
        if (member) return `<@${member.id}>`;
      } catch {}

      return `Unknown (${id})`;
    };

    const formatPermBlock = (oldPerm, newPerm) => {
      const oldAllow = new Set(oldPerm.allow.toArray());
      const oldDeny = new Set(oldPerm.deny.toArray());

      const newAllow = new Set(newPerm.allow.toArray());
      const newDeny = new Set(newPerm.deny.toArray());

      const allPerms = new Set([...oldAllow, ...oldDeny, ...newAllow, ...newDeny]);

      const allow = [];
      const neutral = [];
      const deny = [];

      for (const perm of allPerms) {
        const oldState = oldAllow.has(perm) ? "allow" : oldDeny.has(perm) ? "deny" : "neutral";

        const newState = newAllow.has(perm) ? "allow" : newDeny.has(perm) ? "deny" : "neutral";

        if (oldState === newState) continue;

        if (newState === "allow") allow.push(`✓ ${perm}`);
        else if (newState === "neutral") neutral.push(`/ ${perm}`);
        else if (newState === "deny") deny.push(`✗ ${perm}`);
      }

      const sections = [];

      if (allow.length) {
        sections.push(`**ALLOW**\n- ${allow.join("\n- ")}`);
      }

      if (neutral.length) {
        sections.push(`**NEUTRAL**\n- ${neutral.join("\n- ")}`);
      }

      if (deny.length) {
        sections.push(`**DENY**\n- ${deny.join("\n- ")}`);
      }

      return sections.join("\n\n");
    };

    const oldPerms = oldChannel.permissionOverwrites.cache;
    const newPerms = newChannel.permissionOverwrites.cache;

    const permChanges = [];

    for (const [id, oldOverwrite] of oldPerms) {
      const newOverwrite = newPerms.get(id);

      const name = await resolveTargetName(id, newChannel.guild);

      if (!newOverwrite) {
        permChanges.push({
          name,
          diff: "❌ Overwrite removed"
        });
        continue;
      }

      const diff = formatPermBlock(oldOverwrite, newOverwrite);

      if (diff) {
        permChanges.push({
          name,
          diff
        });
      }
    }

    for (const [id] of newPerms) {
      if (!oldPerms.has(id)) {
        const name = await resolveTargetName(id, newChannel.guild);

        permChanges.push({
          name,
          diff: "➕ Overwrite added"
        });
      }
    }

    if (permChanges.length) {
      changes.push(`\n🔐 **Permission changes:**`);

      for (const p of permChanges) {
        changes.push(`\n**${p.name}**\n${p.diff}`);
      }
    }

    if (changes.length === 0) return;

    const found = await findAuditExecutor(newChannel.guild, {
      types: [
        AuditLogEvent.ChannelUpdate,
        AuditLogEvent.ChannelOverwriteUpdate,
        AuditLogEvent.ChannelOverwriteCreate,
        AuditLogEvent.ChannelOverwriteDelete
      ],
      targetId: newChannel.id
    });

    const channelLine = `Channel: ${newChannel.name} (${newChannel})`;

    await sendActionLog({
      guild: newChannel.guild,
      type: "update",
      title: "Channel Updated",
      description: `${channelLine}\n\n${changes.join("\n")}`,
      executor: found && found.executor,
      fields: [{ name: "Channel ID", value: `\`${newChannel.id}\``, inline: true }]
    });
  }
};
