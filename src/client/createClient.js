"use strict";

const { Client, GatewayIntentBits, Partials } = require("discord.js");
const { setClient } = require("./instance");
const { buildPresence } = require("../services/presence");

const INTENTS = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildInvites,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildEmojisAndStickers
];

const PARTIALS = [
  Partials.Message,
  Partials.Channel,
  Partials.Reaction,
  Partials.User,
  Partials.GuildMember
];

const createClient = () => {
  const client = new Client({ intents: INTENTS, partials: PARTIALS, presence: buildPresence() });
  setClient(client);
  return client;
};

module.exports = { createClient, INTENTS, PARTIALS };
