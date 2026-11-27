"use strict";

function readPositiveIntegerEnv(name, fallback) {
  const parsed = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readIdListEnv(name) {
  const ids = String(process.env[name] || "")
    .split(/[\s,;]+/)
    .filter((value) => /^\d{15,25}$/.test(value));
  return [...new Set(ids)];
}

module.exports = { readPositiveIntegerEnv, readIdListEnv };
