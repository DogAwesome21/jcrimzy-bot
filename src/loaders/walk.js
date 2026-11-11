"use strict";

const fs = require("node:fs");
const path = require("node:path");

const listJsFiles = (dir) => {
  if (!fs.existsSync(dir)) {
    throw new Error(`Directory does not exist: ${dir}`);
  }
  const results = [];
  const visit = (current) => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && entry.name.endsWith(".js")) results.push(full);
    }
  };
  visit(dir);
  return results;
};

const requireModule = (file) => {
  try {
    return require(file);
  } catch (error) {
    const wrapped = new Error(`Failed to load module ${file}: ${error.message}`);
    wrapped.cause = error;
    throw wrapped;
  }
};

module.exports = { listJsFiles, requireModule };
