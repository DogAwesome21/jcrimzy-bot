"use strict";

const config = require("../config");
const { StateFileError, readJsonStrict, writeJsonAtomic } = require("../utils/jsonFile");

const loadTicketState = () => {
  const parsed = readJsonStrict(config.ticketStateFile);
  if (parsed === null) return { nextTicketNumber: 1, tickets: {} };
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StateFileError(`State file ${config.ticketStateFile} must contain a JSON object.`);
  }
  return {
    nextTicketNumber: typeof parsed.nextTicketNumber === "number" ? parsed.nextTicketNumber : 1,
    tickets: parsed.tickets && typeof parsed.tickets === "object" ? parsed.tickets : {}
  };
};

const saveTicketState = (state) => {
  writeJsonAtomic(config.ticketStateFile, state);
};

const ticketState = loadTicketState();

const loadBotState = () => {
  const defaults = {
    counting: {
      enabled: false,
      current: 0,
      lastUserId: null,
      saves: {}
    },
    warnings: {},
    xp: {},
    invites: {},
    reactionRoles: {},
    reactionRoleChannels: {},
    giveaways: {},
    reminders: [],
    events: {},
    sheetNotifications: {},
    security: { compromisedKicks: 0 }
  };

  const parsed = readJsonStrict(config.botStateFile);
  if (parsed === null) return defaults;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StateFileError(`State file ${config.botStateFile} must contain a JSON object.`);
  }

  return {
    ...defaults,
    ...parsed,
    counting: { ...defaults.counting, ...(parsed.counting || {}) },
    warnings: parsed.warnings && typeof parsed.warnings === "object" ? parsed.warnings : {},
    xp: parsed.xp && typeof parsed.xp === "object" ? parsed.xp : {},
    invites: parsed.invites && typeof parsed.invites === "object" ? parsed.invites : {},
    reactionRoles:
      parsed.reactionRoles && typeof parsed.reactionRoles === "object" ? parsed.reactionRoles : {},
    reactionRoleChannels:
      parsed.reactionRoleChannels && typeof parsed.reactionRoleChannels === "object"
        ? parsed.reactionRoleChannels
        : {},
    giveaways: parsed.giveaways && typeof parsed.giveaways === "object" ? parsed.giveaways : {},
    reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
    events: parsed.events && typeof parsed.events === "object" ? parsed.events : {},
    sheetNotifications:
      parsed.sheetNotifications && typeof parsed.sheetNotifications === "object"
        ? parsed.sheetNotifications
        : {},
    security: { ...defaults.security, ...(parsed.security || {}) }
  };
};

const saveBotState = (state) => {
  writeJsonAtomic(config.botStateFile, state);
};

const botState = loadBotState();

const loadCaseState = () => {
  const parsed = readJsonStrict(config.casesFile);
  if (parsed === null) return { version: 1, nextNumber: 1, cases: [] };
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StateFileError(`State file ${config.casesFile} must contain a JSON object.`);
  }
  const cases = Array.isArray(parsed.cases) ? parsed.cases : [];
  const highest = cases.reduce((max, entry) => Math.max(max, Number(entry.number) || 0), 0);
  return {
    version: 1,
    nextNumber: Math.max(Number(parsed.nextNumber) || 1, highest + 1),
    cases
  };
};

const saveCaseState = (state) => {
  writeJsonAtomic(config.casesFile, state);
};

const caseState = loadCaseState();

const getGuildBucket = (bucket, guildId) => {
  if (!bucket[guildId]) bucket[guildId] = {};
  return bucket[guildId];
};

module.exports = {
  StateFileError,
  readJsonStrict,
  writeJsonAtomic,
  loadTicketState,
  saveTicketState,
  ticketState,
  loadBotState,
  saveBotState,
  botState,
  loadCaseState,
  saveCaseState,
  caseState,
  getGuildBucket
};
