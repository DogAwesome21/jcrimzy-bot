"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { findAuditExecutor, findCountedAction } = require("../../services/auditLog");
const fmt = require("../../services/logFormat");

const base = (member) => ({
  type: "voice",
  thumbnail: member.user.displayAvatarURL({ size: 256 })
});

const logServerToggle = async (member, guild, key, value, labels) => {
  const found = await findAuditExecutor(guild, {
    types: AuditLogEvent.MemberUpdate,
    targetId: member.id,
    maxAgeMs: 8000,
    filter: (entry) => entry.changes && entry.changes.some((change) => change.key === key)
  });
  const [on, off] = labels;
  await sendActionLog({
    guild,
    ...base(member),
    type: "voice",
    executor: found && found.executor,
    title: value ? `Member ${on}` : `Member ${off}`,
    description:
      found && found.executor.id !== member.id
        ? `${found.executor} ${(value ? on : off).toLowerCase()} ${member}.`
        : `${member} was ${(value ? on : off).toLowerCase()}.`,
    fields: [
      fmt.userField(member.user),
      ...(found && found.reason ? [fmt.reasonField(found.reason)] : [])
    ]
  });
};

module.exports = {
  name: "voiceStateUpdate",
  once: false,
  async execute(client, oldState, newState) {
    const guild = newState.guild || oldState.guild;
    const member = newState.member || oldState.member;
    if (!guild || !member || member.user.bot) return;

    if (
      oldState.serverMute !== null &&
      newState.serverMute !== null &&
      oldState.serverMute !== newState.serverMute
    ) {
      await logServerToggle(member, guild, "mute", newState.serverMute, [
        "Server Muted",
        "Server Unmuted"
      ]);
    }
    if (
      oldState.serverDeaf !== null &&
      newState.serverDeaf !== null &&
      oldState.serverDeaf !== newState.serverDeaf
    ) {
      await logServerToggle(member, guild, "deaf", newState.serverDeaf, [
        "Server Deafened",
        "Server Undeafened"
      ]);
    }

    const joined = !oldState.channelId && newState.channelId;
    const left = oldState.channelId && !newState.channelId;
    const moved =
      oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId;

    if (joined) {
      await sendActionLog({
        guild,
        ...base(member),
        executor: member.user,
        title: "Voice Join",
        description: `${member} joined ${newState.channel}.`,
        fields: [fmt.userField(member.user), fmt.channelField(newState.channel)]
      });
    } else if (left) {
      const found = await findCountedAction(guild, { types: AuditLogEvent.MemberDisconnect });
      await sendActionLog({
        guild,
        ...base(member),
        executor: found ? found.executor : member.user,
        title: found ? "Member Disconnected" : "Voice Leave",
        description: found
          ? `${found.executor} disconnected ${member} from ${oldState.channel}.`
          : `${member} left ${oldState.channel}.`,
        fields: [fmt.userField(member.user), fmt.channelField(oldState.channel)]
      });
    } else if (moved) {
      const found = await findCountedAction(guild, { types: AuditLogEvent.MemberMove });
      const byModerator = found && found.executor.id !== member.id;
      await sendActionLog({
        guild,
        ...base(member),
        executor: byModerator ? found.executor : member.user,
        title: byModerator ? "Member Moved" : "Voice Move",
        description: byModerator
          ? `${found.executor} moved ${member} from ${oldState.channel} to ${newState.channel}.`
          : `${member} moved from ${oldState.channel} to ${newState.channel}.`,
        fields: [
          fmt.userField(member.user),
          { name: "From", value: `${oldState.channel}`, inline: true },
          { name: "To", value: `${newState.channel}`, inline: true }
        ]
      });
    }
  }
};
