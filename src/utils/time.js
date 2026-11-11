"use strict";

const timestampNow = () => new Date().toISOString();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const formatDurationShort = (durationMs) => {
  let remaining = Math.max(0, Math.floor(durationMs / 1000));
  if (!remaining) return "0s";

  const parts = [];
  const units = [
    { label: "w", size: 7 * 24 * 60 * 60 },
    { label: "d", size: 24 * 60 * 60 },
    { label: "h", size: 60 * 60 },
    { label: "m", size: 60 },
    { label: "s", size: 1 }
  ];

  for (const unit of units) {
    const value = Math.floor(remaining / unit.size);
    if (!value) continue;
    parts.push(`${value}${unit.label}`);
    remaining -= value * unit.size;
    if (parts.length === 3) break;
  }

  return parts.join(" ");
};

const parseDurationInput = (input) => {
  const trimmed = input.trim().toLowerCase();
  const re = /(\d+)\s*([smhdw])/g;
  let total = 0;
  let matched = false;
  let match = re.exec(trimmed);
  while (match) {
    matched = true;
    const value = Number(match[1]);
    const unit = match[2];
    if (unit === "s") total += value * 1000;
    if (unit === "m") total += value * 60 * 1000;
    if (unit === "h") total += value * 60 * 60 * 1000;
    if (unit === "d") total += value * 24 * 60 * 60 * 1000;
    if (unit === "w") total += value * 7 * 24 * 60 * 60 * 1000;
    match = re.exec(trimmed);
  }

  if (!matched && /^\d+$/.test(trimmed)) {
    total = Number(trimmed) * 60 * 1000;
    matched = true;
  }

  if (!matched || total <= 0) return null;
  return total;
};

module.exports = { timestampNow, sleep, formatDurationShort, parseDurationInput };
