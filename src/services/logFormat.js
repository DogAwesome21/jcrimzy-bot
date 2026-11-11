"use strict";

const { truncateForEmbed } = require("../utils/text");

const unix = (ms) => Math.floor(ms / 1000);

const fullTime = (ms) => `<t:${unix(ms)}:F> (<t:${unix(ms)}:R>)`;
const relativeTime = (ms) => `<t:${unix(ms)}:R>`;

const code = (value) => `\`${value}\``;

const userField = (user, name = "Member", inline = true) => ({
  name,
  value: `${user}\n${code(user.id)}`,
  inline
});

const channelField = (channel, name = "Channel", inline = true) => ({
  name,
  value: `${channel}\n${code(channel.id)}`,
  inline
});

const beforeAfter = (before, after, { inline = true } = {}) => [
  {
    name: "Before",
    value: before === undefined || before === null || before === "" ? "None" : String(before),
    inline
  },
  {
    name: "After",
    value: after === undefined || after === null || after === "" ? "None" : String(after),
    inline
  }
];

const roleMentions = (ids) => ids.map((id) => `<@&${id}>`).join(" ");

const reasonField = (reason) => ({
  name: "Reason",
  value: reason || "No reason recorded"
});

const describeDuration = (ms) => {
  const units = [
    ["day", 86400000],
    ["hour", 3600000],
    ["minute", 60000],
    ["second", 1000]
  ];
  const parts = [];
  let rest = Math.max(0, Math.round(ms / 1000) * 1000);
  for (const [name, size] of units) {
    const amount = Math.floor(rest / size);
    if (amount > 0) {
      parts.push(`${amount} ${name}${amount === 1 ? "" : "s"}`);
      rest -= amount * size;
    }
    if (parts.length === 2) break;
  }
  return parts.length ? parts.join(", ") : "under a second";
};

const link = (label, url) => (url ? `[${label}](${url})` : "None");

module.exports = {
  unix,
  fullTime,
  relativeTime,
  code,
  userField,
  channelField,
  beforeAfter,
  roleMentions,
  reasonField,
  describeDuration,
  link,
  clip: truncateForEmbed
};
