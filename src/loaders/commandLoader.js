"use strict";

const path = require("node:path");
const { listJsFiles, requireModule } = require("./walk");

const COMMANDS_DIR = path.join(__dirname, "..", "commands");

const getName = (command) => {
  const json =
    command.data && typeof command.data.toJSON === "function" ? command.data.toJSON() : null;
  return json && typeof json.name === "string" ? json.name : null;
};

const loadCommands = (dir = COMMANDS_DIR) => {
  const commands = new Map();
  const sources = new Map();
  const errors = [];

  for (const file of listJsFiles(dir)) {
    let mod;
    try {
      mod = requireModule(file);
    } catch (error) {
      errors.push(error.message);
      continue;
    }

    const entries = Array.isArray(mod.commands) ? mod.commands : [mod];
    for (const entry of entries) {
      const name = entry && entry.data ? getName(entry) : null;
      if (!name) {
        errors.push(`${file}: command must export "data" (a slash command builder with a name).`);
        continue;
      }
      if (typeof entry.execute !== "function") {
        errors.push(`${file}: command "${name}" must export an "execute" function.`);
        continue;
      }
      if (entry.access !== undefined && !["owner", "staff"].includes(entry.access)) {
        errors.push(`${file}: command "${name}" has invalid access "${entry.access}".`);
        continue;
      }
      if (commands.has(name)) {
        errors.push(
          `Duplicate command "${name}" in ${file} (already defined in ${sources.get(name)}).`
        );
        continue;
      }
      commands.set(name, entry);
      sources.set(name, file);
    }
  }

  return { commands, sources, errors };
};

const loadCommandsStrict = (dir) => {
  const result = loadCommands(dir);
  if (result.errors.length) {
    throw new Error(`Command loading failed:\n - ${result.errors.join("\n - ")}`);
  }
  return result;
};

module.exports = { loadCommands, loadCommandsStrict, COMMANDS_DIR };
