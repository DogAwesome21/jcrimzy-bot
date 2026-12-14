"use strict";

const SNOWFLAKE = /^\d{15,25}$/;

const ID_VARIABLES = [
  "GUILD_ID",
  "DISCORD_GUILD_ID",
  "OWNER_ROLE_ID",
  "TICKETS_SUPPORT_ROLE_ID",
  "STAFF_TEAM_ROLE_ID",
  "MANAGER_ROLE_ID",
  "TRANSCRIPTS_CHANNEL_ID",
  "COUNTING_CHANNEL_ID",
  "NOCOUNTING_ROLE_ID",
  "STRIKE_1_ROLE_ID",
  "STRIKE_2_ROLE_ID",
  "PARTNERSHIP_MANAGER_ROLE_ID",
  "KILLTICKET_OWNER_USER_ID",
  "WELCOME_CHANNEL_ID",
  "LEVEL_UP_CHANNEL_ID",
  "MODERATION_LOG_CHANNEL_ID",
  "POLLS_CHANNEL_ID",
  "GENERAL_CHANNEL_ID",
  "BOT_COMMANDS_CHANNEL_ID",
  "SUGGESTIONS_CHANNEL_ID",
  "STAFF_APPLICATIONS_CHANNEL_ID",
  "PLAYER_APPLICATIONS_CHANNEL_ID",
  "ABSENCE_SETUP_CHANNEL_ID",
  "ABSENCE_REVIEW_CHANNEL_ID",
  "COMPROMISED_ACCOUNT_CHANNEL_ID",
  "GAMBLING_CHANNEL_ID",
  "SUPPORT_CATEGORY_ID",
  "REPORT_CATEGORY_ID",
  "APPEAL_CATEGORY_ID",
  "PARTNERSHIP_CATEGORY_ID",
  "KILL_TICKET_CATEGORY_ID",
  "WEBSITE_STAFF_REVIEW_CHANNEL_ID",
  "WEBSITE_ANNOUNCEMENT_CHANNEL_ID"
];

const TOKEN_VARIABLES = ["DISCORD_TOKEN", "TOKEN", "BOT_TOKEN"];

const validateConfig = (env = process.env, { requireToken = true } = {}) => {
  const errors = [];
  const warnings = [];

  const tokenSource = TOKEN_VARIABLES.find((name) => env[name] && env[name].trim()) || null;
  if (!tokenSource && requireToken) {
    errors.push(
      "Missing bot token. Set DISCORD_TOKEN (preferred; TOKEN and BOT_TOKEN are also accepted) in .env or your host panel."
    );
  } else if (tokenSource && tokenSource !== "DISCORD_TOKEN") {
    warnings.push(`Token read from ${tokenSource}; DISCORD_TOKEN is the preferred name.`);
  }

  for (const name of ID_VARIABLES) {
    const value = env[name];
    if (value !== undefined && value !== "" && !SNOWFLAKE.test(value.trim())) {
      errors.push(`${name} is set but is not a valid Discord ID (expected digits only).`);
    }
  }

  const sudoEntries = String(env.SUDO_ROLE_IDS || "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (sudoEntries.some((value) => !SNOWFLAKE.test(value))) {
    errors.push(
      "SUDO_ROLE_IDS has an entry that is not a valid Discord ID (expected digits only, separated by commas)."
    );
  }

  const numberVariables = [
    "DMBOT_DELAY_SECONDS",
    "DMBOT_MAX_TARGETS",
    "DMBOT_RETRY_BASE_SECONDS",
    "WEBSYNC_POLL_SECONDS"
  ];
  for (const name of numberVariables) {
    const value = env[name];
    if (value !== undefined && value !== "" && !(Number.parseInt(value, 10) > 0)) {
      warnings.push(`${name} is not a positive integer; the default will be used.`);
    }
  }

  const websiteUrl = (env.WEBSITE_URL || env.JCRIMZY_WEBSITE_URL || "").trim();
  const websiteKey = (env.WEBSITE_BOT_API_KEY || env.BOT_API_KEY || "").trim();
  if (websiteUrl) {
    try {
      const parsed = new URL(websiteUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        errors.push("WEBSITE_URL must start with https:// or http://.");
      }
    } catch {
      errors.push("WEBSITE_URL is set but is not a valid URL.");
    }
    if (!websiteKey) {
      warnings.push("WEBSITE_URL is set without WEBSITE_BOT_API_KEY; website sync stays off.");
    }
  } else if (websiteKey) {
    warnings.push("WEBSITE_BOT_API_KEY is set without WEBSITE_URL; website sync stays off.");
  }

  const hasSyncLogin =
    (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL) &&
    (env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN);
  if (hasSyncLogin && !(env.WEBSYNC_SECRET && env.WEBSYNC_SECRET.trim())) {
    warnings.push("The legacy Upstash website link needs WEBSYNC_SECRET as well; it stays off until that is set.");
  }

  return { ok: errors.length === 0, errors, warnings, tokenSource };
};

module.exports = { validateConfig, ID_VARIABLES, TOKEN_VARIABLES };
