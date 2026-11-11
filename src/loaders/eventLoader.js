"use strict";

const path = require("node:path");
const { listJsFiles, requireModule } = require("./walk");

const EVENTS_DIR = path.join(__dirname, "..", "events");

const loadEvents = (dir = EVENTS_DIR) => {
  const events = [];
  const errors = [];
  const seenFiles = new Set();

  for (const file of listJsFiles(dir)) {
    let mod;
    try {
      mod = requireModule(file);
    } catch (error) {
      errors.push(error.message);
      continue;
    }
    if (!mod || typeof mod.name !== "string" || !mod.name) {
      errors.push(`${file}: event module must export a string "name".`);
      continue;
    }
    if (typeof mod.execute !== "function") {
      errors.push(`${file}: event "${mod.name}" must export an "execute" function.`);
      continue;
    }
    if (seenFiles.has(file)) continue;
    seenFiles.add(file);
    events.push({ name: mod.name, once: Boolean(mod.once), execute: mod.execute, file });
  }

  return { events, errors };
};

const loadEventsStrict = (dir) => {
  const result = loadEvents(dir);
  if (result.errors.length) {
    throw new Error(`Event loading failed:\n - ${result.errors.join("\n - ")}`);
  }
  return result;
};

const registerEvents = (client, events, logger = console) => {
  if (client.__eventsRegistered) {
    throw new Error("Events were already registered on this client.");
  }
  client.__eventsRegistered = true;

  for (const event of events) {
    const listener = async (...args) => {
      try {
        await event.execute(client, ...args);
      } catch (error) {
        logger.error(
          `Event "${event.name}" (${path.relative(EVENTS_DIR, event.file)}) failed:`,
          error
        );
      }
    };
    if (event.once) client.once(event.name, listener);
    else client.on(event.name, listener);
  }
  return events.length;
};

module.exports = { loadEvents, loadEventsStrict, registerEvents, EVENTS_DIR };
