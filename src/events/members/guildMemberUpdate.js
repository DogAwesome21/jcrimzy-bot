"use strict";

const { AuditLogEvent } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const {
  auditChange,
  findAuditExecutor,
  notReportedYet,
  rememberReported
} = require("../../services/auditLog");
const { recordAuditCase } = require("../../features/moderation/cases");
const fmt = require("../../services/logFormat");
const { alertRoleGiven } = require("../../features/alerts/alerts");
const websiteApi = require("../../services/websiteApi");

const syncMemberRolesToWebsite = (member) => {
  if (!websiteApi.isConfigured()) return;
  const roleIds = [...member.roles.cache.keys()].filter((id) => id !== member.guild.id);
  websiteApi.syncRoles(member.id, roleIds, true).catch((error) => {
    if (error && error.status === 404) return;
    console.warn(`[website-sync] Role sync skipped for ${member.id}: ${error.message}`);
  });
};

const recentRoleChanges = new Map();
const isDuplicateRoleChange = (signature) => {
  const now = Date.now();
  for (const [key, at] of recentRoleChanges) if (now - at > 5000) recentRoleChanges.delete(key);
  if (recentRoleChanges.has(signature)) return true;
  recentRoleChanges.set(signature, now);
  return false;
};

const normalizeNick = (value) => value || null;

const hasChange = (entry, keys) => entry.changes && entry.changes.some((c) => keys.includes(c.key));

const baseOptions = (member) => ({
  guild: member.guild,
  thumbnail: member.user.displayAvatarURL({ size: 256 })
});

const actorLine = (member, executor, doneBy, doneBySelf) =>
  executor && executor.id !== member.id ? `${executor} ${doneBy}` : `${member} ${doneBySelf}`;

const logNickname = async (member, before, after, found) => {
  await sendActionLog({
    ...baseOptions(member),
    type: "update",
    title: "Nickname Changed",
    description: actorLine(
      member,
      found && found.executor,
      `changed the nickname of ${member}.`,
      "changed their nickname."
    ),
    executor: found && found.executor,
    fields: [
      fmt.userField(member.user),
      ...fmt.beforeAfter(before, after),
      ...(found && found.reason ? [fmt.reasonField(found.reason)] : [])
    ]
  });
};

const logTimeout = async (member, beforeMs, afterMs, found) => {
  const now = Date.now();
  const active = (ms) => ms && ms > now;
  let title;
  let fields;

  if (active(afterMs) && !active(beforeMs)) {
    title = "Member Timed Out";
    fields = [
      fmt.userField(member.user),
      { name: "Duration", value: fmt.describeDuration(afterMs - now), inline: true },
      { name: "Ends", value: fmt.fullTime(afterMs) }
    ];
  } else if (active(afterMs) && active(beforeMs)) {
    title = "Timeout Changed";
    fields = [
      fmt.userField(member.user),
      { name: "Previously ended", value: fmt.fullTime(beforeMs), inline: false },
      { name: "Now ends", value: fmt.fullTime(afterMs), inline: false }
    ];
  } else if (active(beforeMs) && !afterMs) {
    title = "Timeout Removed";
    fields = [
      fmt.userField(member.user),
      { name: "Was set to end", value: fmt.fullTime(beforeMs) }
    ];
  } else {
    return;
  }

  if (title === "Member Timed Out" || title === "Timeout Removed") {
    recordAuditCase({
      type: title === "Member Timed Out" ? "timeout" : "untimeout",
      user: member.user,
      found,
      durationMs: title === "Member Timed Out" ? afterMs - now : undefined,
      botId: member.client.user.id
    });
  }

  if (found && found.reason) fields.push(fmt.reasonField(found.reason));
  await sendActionLog({
    ...baseOptions(member),
    type: "timeout",
    title,
    description: actorLine(
      member,
      found && found.executor,
      title === "Member Timed Out"
        ? `timed out ${member}.`
        : title === "Timeout Removed"
          ? `removed the timeout from ${member}.`
          : `changed the timeout of ${member}.`,
      "had their timeout updated."
    ),
    executor: found && found.executor,
    fields
  });
};

const logRoles = async (member, added, removed, found) => {
  if (!added.length && !removed.length) return;
  const signature = `${member.id}|+${[...added].sort()}|-${[...removed].sort()}`;
  if (isDuplicateRoleChange(signature)) return;

  alertRoleGiven(member, added, found);
  syncMemberRolesToWebsite(member);

  const fields = [fmt.userField(member.user)];
  if (added.length) fields.push({ name: "Added", value: fmt.roleMentions(added), inline: false });
  if (removed.length)
    fields.push({ name: "Removed", value: fmt.roleMentions(removed), inline: false });
  if (found && found.reason) fields.push(fmt.reasonField(found.reason));

  await sendActionLog({
    ...baseOptions(member),
    type: "update",
    title:
      added.length && removed.length
        ? "Roles Updated"
        : added.length
          ? "Roles Added"
          : "Roles Removed",
    description: actorLine(
      member,
      found && found.executor,
      `updated the roles of ${member}.`,
      "had their roles updated."
    ),
    executor: found && found.executor,
    fields
  });
};

const logServerAvatar = async (member, oldMember) => {
  const before = oldMember.avatarURL({ size: 512 });
  const after = member.avatarURL({ size: 512 });
  await sendActionLog({
    guild: member.guild,
    type: "update",
    title: after ? "Server Avatar Changed" : "Server Avatar Removed",
    description: `${member} ${after ? "changed" : "removed"} their server avatar.`,
    executor: member.user,
    thumbnail: before || undefined,
    image: after || member.user.displayAvatarURL({ size: 512 }),
    fields: [
      fmt.userField(member.user),
      { name: "Before", value: fmt.link("Previous avatar", before), inline: true },
      {
        name: "After",
        value: after ? fmt.link("New avatar", after) : "None (global avatar is shown)",
        inline: true
      }
    ]
  });
};

const rolesFromEntry = (found) => {
  const read = (key) => ((auditChange(found, key) || {}).new || []).map((role) => role.id);
  return { added: read("$add"), removed: read("$remove") };
};

const handlePartial = async (member) => {
  const roleEntry = await findAuditExecutor(member.guild, {
    types: AuditLogEvent.MemberRoleUpdate,
    targetId: member.id,
    maxAgeMs: 8000,
    filter: (entry) => notReportedYet(entry) && hasChange(entry, ["$add", "$remove"])
  });
  if (roleEntry) {
    rememberReported(roleEntry.entry);
    const { added, removed } = rolesFromEntry(roleEntry);
    await logRoles(member, added, removed, roleEntry);
  }

  const currentTimeout = member.communicationDisabledUntil
    ? member.communicationDisabledUntil.toISOString()
    : null;
  const updateEntry = await findAuditExecutor(member.guild, {
    types: AuditLogEvent.MemberUpdate,
    targetId: member.id,
    maxAgeMs: 8000,
    filter: (entry) => {
      if (!notReportedYet(entry)) return false;
      const nick = entry.changes && entry.changes.find((c) => c.key === "nick");
      const timeout =
        entry.changes && entry.changes.find((c) => c.key === "communication_disabled_until");
      return (
        (nick && normalizeNick(nick.new) === normalizeNick(member.nickname)) ||
        (timeout && (timeout.new || null) === currentTimeout)
      );
    }
  });
  if (!updateEntry) return;
  rememberReported(updateEntry.entry);

  const nick = auditChange(updateEntry, "nick");
  if (nick && normalizeNick(nick.new) === normalizeNick(member.nickname)) {
    await logNickname(member, nick.old, nick.new, updateEntry);
  }
  const timeout = auditChange(updateEntry, "communication_disabled_until");
  if (timeout && (timeout.new || null) === currentTimeout) {
    await logTimeout(
      member,
      timeout.old ? Date.parse(timeout.old) : null,
      timeout.new ? Date.parse(timeout.new) : null,
      updateEntry
    );
  }
};

module.exports = {
  name: "guildMemberUpdate",
  once: false,
  async execute(client, oldMember, newMember) {
    if (!oldMember || oldMember.partial) {
      await handlePartial(newMember);
      return;
    }

    if (oldMember.nickname !== newMember.nickname) {
      const found = await findAuditExecutor(newMember.guild, {
        types: AuditLogEvent.MemberUpdate,
        targetId: newMember.id,
        filter: (entry) => hasChange(entry, ["nick"])
      });
      await logNickname(newMember, oldMember.nickname, newMember.nickname, found);
    }

    const beforeTimeout = oldMember.communicationDisabledUntilTimestamp || null;
    const afterTimeout = newMember.communicationDisabledUntilTimestamp || null;
    if (beforeTimeout !== afterTimeout) {
      const found = await findAuditExecutor(newMember.guild, {
        types: AuditLogEvent.MemberUpdate,
        targetId: newMember.id,
        filter: (entry) => hasChange(entry, ["communication_disabled_until"])
      });
      await logTimeout(newMember, beforeTimeout, afterTimeout, found);
    }

    const oldRoles = new Set(oldMember.roles.cache.keys());
    const newRoles = new Set(newMember.roles.cache.keys());
    const added = [...newRoles].filter((id) => !oldRoles.has(id));
    const removed = [...oldRoles].filter((id) => !newRoles.has(id));
    if (added.length || removed.length) {
      const found = await findAuditExecutor(newMember.guild, {
        types: AuditLogEvent.MemberRoleUpdate,
        targetId: newMember.id,
        filter: (entry) => hasChange(entry, ["$add", "$remove"])
      });
      await logRoles(newMember, added, removed, found);
    }

    if (oldMember.avatar !== newMember.avatar) {
      await logServerAvatar(newMember, oldMember);
    }
  }
};
