"use strict";

const crypto = require("node:crypto");
const { PermissionFlagsBits } = require("discord.js");
const { recordCase } = require("../../features/moderation/cases");
const { sendActionLog } = require("../actionLog");
const presence = require("../presence");
const settingsService = require("../settingsService");
const { BoundedMap } = require("../../utils/BoundedMap");
const { canEditSetting, getAccessLevel } = require("./access");
const { NOTIFICATION_HANDLERS } = require("./notifications");
const { getSecret } = require("./upstash");

const SNOWFLAKE = /^\d{15,25}$/;
const JOB_ID = /^[A-Za-z0-9_-]{8,64}$/;
const JOB_MAX_AGE_MS = 10 * 60 * 1000;
const MAX_NOTE_LENGTH = 1000;

const handled = new BoundedMap(500);

const ok = (message, extra = {}) => ({ ok: true, message, ...extra });
const fail = (message) => ({ ok: false, message });

const unwrap = (raw) => {
  try {
    const envelope = JSON.parse(raw);
    if (typeof envelope.body !== "string" || typeof envelope.sig !== "string") return null;
    const expected = crypto.createHmac("sha256", getSecret()).update(envelope.body).digest();
    const given = Buffer.from(envelope.sig, "hex");
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    return JSON.parse(envelope.body);
  } catch {
    return null;
  }
};

const logChange = (guild, user, title, description, fields) =>
  sendActionLog({ guild, executor: user, type: "update", title, description, fields });

const channelWarning = (guild, definition, value) => {
  if (definition.type !== "channel") return "";
  const channel = guild.channels.cache.get(value);
  const me = guild.members.me;
  const permissions = channel && me && channel.permissionsFor(me);
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
  return permissions && !needed.every((flag) => permissions.has(flag))
    ? ` Warning: the bot cannot currently send messages in #${channel.name}.`
    : "";
};

const setSetting = async ({ guild, level, payload }) => {
  const { key, value } = payload;
  if (typeof key !== "string") return fail("No setting was given.");
  let definition;
  try {
    definition = settingsService.getDefinition(key);
  } catch {
    return fail("That setting does not exist.");
  }
  if (!canEditSetting(level, key)) {
    return fail("Only the server owner or someone with the owner role can change this setting.");
  }
  if (definition.type === "role" && value === guild.id) {
    return fail("@everyone can't be used for this setting.");
  }
  try {
    const { oldText, newText } = settingsService.setSetting(key, value);
    await logChange(
      guild,
      level.user,
      "Setting Changed",
      `<@${level.user.id}> changed **${definition.label}** on the website.`,
      [
        { name: "Before", value: oldText, inline: true },
        { name: "After", value: newText, inline: true }
      ]
    );
    return ok(`Saved: ${definition.label}.${channelWarning(guild, definition, value)}`);
  } catch (error) {
    return fail(`Not saved: ${error.message}`);
  }
};

const resetSetting = async ({ guild, level, payload }) => {
  const { key } = payload;
  if (typeof key !== "string") return fail("No setting was given.");
  let definition;
  try {
    definition = settingsService.getDefinition(key);
  } catch {
    return fail("That setting does not exist.");
  }
  if (!canEditSetting(level, key)) {
    return fail("Only the server owner or someone with the owner role can change this setting.");
  }
  try {
    const { oldText, newText } = settingsService.resetSetting(key);
    await logChange(
      guild,
      level.user,
      "Setting Reset",
      `<@${level.user.id}> reset **${definition.label}** on the website.`,
      [
        { name: "Before", value: oldText, inline: true },
        { name: "After", value: newText, inline: true }
      ]
    );
    return ok(`Reset: ${definition.label}.`);
  } catch (error) {
    return fail(`Not reset: ${error.message}`);
  }
};

const setPresence = async ({ client, guild, level, payload }) => {
  const patch = {};
  for (const field of ["status", "activityType", "activityText"]) {
    if (payload[field] !== undefined) patch[field] = payload[field];
  }
  try {
    const saved = presence.updatePresence(client, patch);
    await logChange(
      guild,
      level.user,
      "Bot Status Changed",
      `<@${level.user.id}> changed the bot status on the website.`,
      [
        { name: "Status", value: saved.status, inline: true },
        {
          name: "Activity",
          value: saved.activityType === "none" ? "none" : `${saved.activityType}: ${saved.activityText}`,
          inline: true
        }
      ]
    );
    return ok("Status saved.");
  } catch (error) {
    return fail(`Not saved: ${error.message}`);
  }
};

const setBio = async ({ client, guild, level, payload }) => {
  try {
    const bio = await presence.updateBio(client, payload.text);
    await logChange(
      guild,
      level.user,
      "Bot Bio Changed",
      `<@${level.user.id}> changed the bot's bio on the website.`,
      [{ name: "New bio", value: bio || "(cleared)" }]
    );
    return ok(bio ? "Bio saved." : "Bio cleared.");
  } catch (error) {
    return fail(`Not saved: ${error.message}`);
  }
};

const addNote = async ({ client, guild, level, payload }) => {
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (!SNOWFLAKE.test(String(payload.userId))) return fail("That is not a valid Discord user ID.");
  if (!text) return fail("Write the note first.");
  if (text.length > MAX_NOTE_LENGTH) return fail(`A note can be at most ${MAX_NOTE_LENGTH} characters.`);

  const target = await client.users.fetch(payload.userId).catch(() => null);
  if (!target) return fail("No Discord user was found with that ID.");

  const entry = recordCase({
    type: "note",
    userId: target.id,
    userName: target.tag,
    moderatorId: level.user.id,
    moderatorName: level.user.tag,
    reason: text,
    source: "website"
  });
  if (!entry) return fail("The note could not be saved. Please try again.");

  await sendActionLog({
    guild,
    executor: level.user,
    type: "moderation",
    title: "Moderation Note Added",
    description: `<@${level.user.id}> added a note about <@${target.id}> on the website (case #${entry.number}).`,
    fields: [{ name: "Note", value: text }]
  });
  return ok(`Note saved as case #${entry.number}.`, { caseNumber: entry.number });
};

const HANDLERS = {
  setSetting: { run: setSetting, needs: "canManage" },
  resetSetting: { run: resetSetting, needs: "canManage" },
  setPresence: { run: setPresence, needs: "canManage" },
  setBio: { run: setBio, needs: "canManage" },
  addNote: { run: addNote, needs: "canModerate" }
};

const processStructuredJob = async (client, guild, job) => {
  if (!job || typeof job !== "object" || !JOB_ID.test(String(job.id))) return null;
  if (handled.has(job.id)) return null;
  handled.set(job.id, true);

  const payload = job.payload && typeof job.payload === "object" ? job.payload : {};

  // Website-initiated notification delivery jobs (already authenticated by the Website Bot API key)
  if (Object.prototype.hasOwnProperty.call(NOTIFICATION_HANDLERS, job.type)) {
    try {
      const outcome = await NOTIFICATION_HANDLERS[job.type]({ client, guild, payload });
      return { id: job.id, type: job.type, isNotification: true, result: { ...outcome, at: Date.now() } };
    } catch (error) {
      console.error(`Website notification job ${job.type} failed:`, error);
      return {
        id: job.id,
        type: job.type,
        isNotification: true,
        result: { ...fail(error.message || "Notification delivery failed."), at: Date.now() }
      };
    }
  }

  const result = await (async () => {
    const handler = HANDLERS[job.type];
    const by = job.by && String(job.by.id);
    if (!handler || !SNOWFLAKE.test(by || "")) return fail("That request was not understood.");
    if (!Number.isFinite(job.at) || Date.now() - job.at > JOB_MAX_AGE_MS) {
      return fail("That request expired before the bot picked it up. Please try again.");
    }
    const level = await getAccessLevel(guild, by);
    if (!level[handler.needs]) return fail("You don't have access to do that.");
    try {
      return await handler.run({ client, guild, level, payload });
    } catch (error) {
      console.error(`Website job ${job.type} failed:`, error);
      return fail("Something went wrong in the bot. Please try again.");
    }
  })();

  return { id: job.id, type: job.type, isNotification: false, result: { ...result, at: Date.now() } };
};

const processJob = async (client, guild, raw) => {
  const job = unwrap(raw);
  if (!job) return null;
  return processStructuredJob(client, guild, job);
};

module.exports = { processJob, processStructuredJob };
