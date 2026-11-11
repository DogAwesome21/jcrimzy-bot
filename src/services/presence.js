"use strict";

const { ActivityType } = require("discord.js");
const settings = require("../config/settings");

const STATUSES = [
  { value: "online", label: "Online" },
  { value: "idle", label: "Idle" },
  { value: "dnd", label: "Do Not Disturb" },
  { value: "invisible", label: "Invisible" }
];

const ACTIVITY_TYPES = [
  { value: "none", label: "No activity" },
  { value: "playing", label: "Playing", type: ActivityType.Playing },
  { value: "watching", label: "Watching", type: ActivityType.Watching },
  { value: "listening", label: "Listening to", type: ActivityType.Listening },
  { value: "competing", label: "Competing in", type: ActivityType.Competing },
  { value: "custom", label: "Custom status (plain text)", type: ActivityType.Custom }
];

const MAX_ACTIVITY_LENGTH = 128;
const MAX_BIO_LENGTH = 400;

const DEFAULT_PRESENCE = { status: "online", activityType: "none", activityText: "" };

const getPresenceSettings = () => ({
  ...DEFAULT_PRESENCE,
  ...(settings.ensureLoaded().presence || {})
});

const getBio = () => settings.ensureLoaded().bio;

const buildPresence = (saved = getPresenceSettings()) => {
  const activity = ACTIVITY_TYPES.find((entry) => entry.value === saved.activityType);
  const activities =
    activity && activity.type !== undefined && saved.activityText
      ? [
          activity.type === ActivityType.Custom
            ? { name: "Custom Status", type: ActivityType.Custom, state: saved.activityText }
            : { name: saved.activityText, type: activity.type }
        ]
      : [];
  return { status: saved.status, activities };
};

const applyPresence = (client) => {
  if (!client.user) return;
  client.user.setPresence(buildPresence());
};

const updatePresence = (client, patch) => {
  const next = { ...getPresenceSettings(), ...patch };

  if (!STATUSES.some((entry) => entry.value === next.status)) throw new Error("Unknown status.");
  if (!ACTIVITY_TYPES.some((entry) => entry.value === next.activityType)) {
    throw new Error("Unknown activity type.");
  }
  next.activityText = String(next.activityText || "").trim();
  if (next.activityText.length > MAX_ACTIVITY_LENGTH) {
    throw new Error(`The activity text can be at most ${MAX_ACTIVITY_LENGTH} characters.`);
  }
  if (next.activityType === "none") next.activityText = "";

  settings.ensureLoaded().presence = next;
  settings.saveStore();
  applyPresence(client);
  return next;
};

const updateBio = async (client, text) => {
  const bio = String(text || "").trim();
  if (bio.length > MAX_BIO_LENGTH) {
    throw new Error(`The bio can be at most ${MAX_BIO_LENGTH} characters.`);
  }
  if (!client.application) throw new Error("The bot is not fully connected yet.");

  await client.application.edit({ description: bio });
  settings.ensureLoaded().bio = bio;
  settings.saveStore();
  return bio;
};

module.exports = {
  STATUSES,
  ACTIVITY_TYPES,
  MAX_ACTIVITY_LENGTH,
  MAX_BIO_LENGTH,
  getPresenceSettings,
  getBio,
  buildPresence,
  applyPresence,
  updatePresence,
  updateBio
};
