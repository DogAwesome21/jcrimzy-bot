"use strict";

const path = require("node:path");
const { ROOT_DIR, DATA_DIR } = require("./paths");

require("dotenv").config({ path: path.join(ROOT_DIR, ".env"), quiet: true });

const { BRAND_ICON_ATTACHMENT_URL, BRAND_BANNER_ATTACHMENT_URL } = require("../../brand-assets");
const settings = require("./settings");
const { readIdListEnv } = require("./env");

const rawToken = process.env.DISCORD_TOKEN || process.env.TOKEN || process.env.BOT_TOKEN;

const config = {
  ROOT_DIR,
  DATA_DIR,
  token: rawToken ? rawToken.trim() : null,
  guildId: process.env.GUILD_ID || process.env.DISCORD_GUILD_ID,
  sudoRoleIds: readIdListEnv("SUDO_ROLE_IDS"),
  welcomeBannerUrl: BRAND_BANNER_ATTACHMENT_URL,
  rulesThumbnailUrl: BRAND_ICON_ATTACHMENT_URL,
  ticketStateFile: path.join(DATA_DIR, "ticket-state.json"),
  botStateFile: path.join(DATA_DIR, "bot-state.json"),
  casesFile: path.join(DATA_DIR, "cases.json"),
  gamblingChannelId: process.env.GAMBLING_CHANNEL_ID || "1547430482910904360",
  gamblingDataFile: path.join(DATA_DIR, "gambling-db.json"),
  ticketTypeConfig: {
    support: { label: "Support", categoryId: null, reasonPrompt: "How can we help you today?" },
    report: { label: "Report", categoryId: null, reasonPrompt: "What do you need to report?" },
    appeal: {
      label: "Appeal",
      categoryId: null,
      reasonPrompt: "Why should this appeal be reviewed?"
    },
    partnership: {
      label: "Partnership",
      categoryId: null,
      reasonPrompt: "Tell us about your partnership request."
    },
    kill_ticket: {
      label: "Kill Ticket",
      categoryId: null,
      reasonPrompt: "What do you need help with for this ticket?"
    }
  }
};

const sources = {};

const refresh = () => {
  const computed = settings.computeAll();
  for (const definition of settings.DEFINITIONS) {
    const value = computed.values[definition.key];
    if (definition.ticketType) {
      config.ticketTypeConfig[definition.ticketType].categoryId = value;
    } else {
      config[definition.key] = value;
    }
    sources[definition.key] = computed.sources[definition.key];
  }
};

refresh();

Object.defineProperty(config, "refresh", { value: refresh, enumerable: false });
Object.defineProperty(config, "sources", { value: sources, enumerable: false });

module.exports = config;
