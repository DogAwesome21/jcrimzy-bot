"use strict";

const path = require("node:path");
const { listJsFiles, requireModule } = require("./walk");

const INTERACTIONS_DIR = path.join(__dirname, "..", "interactions");

const loadInteractionHandlers = (dir = INTERACTIONS_DIR) => {
  const handlers = [];
  const errors = [];
  const ids = new Map();

  for (const file of listJsFiles(dir)) {
    let mod;
    try {
      mod = requireModule(file);
    } catch (error) {
      errors.push(error.message);
      continue;
    }
    if (
      !mod ||
      typeof mod.id !== "string" ||
      typeof mod.matches !== "function" ||
      typeof mod.execute !== "function"
    ) {
      errors.push(`${file}: interaction handler must export "id", "matches" and "execute".`);
      continue;
    }
    if (ids.has(mod.id)) {
      errors.push(
        `Duplicate interaction handler id "${mod.id}" in ${file} (also in ${ids.get(mod.id)}).`
      );
      continue;
    }
    ids.set(mod.id, file);
    handlers.push({ id: mod.id, matches: mod.matches, execute: mod.execute, file });
  }

  return { handlers, errors };
};

const loadInteractionHandlersStrict = (dir) => {
  const result = loadInteractionHandlers(dir);
  if (result.errors.length) {
    throw new Error(`Interaction handler loading failed:\n - ${result.errors.join("\n - ")}`);
  }
  return result;
};

module.exports = { loadInteractionHandlers, loadInteractionHandlersStrict, INTERACTIONS_DIR };
