"use strict";

const config = require("../config");
const settings = require("../config/settings");

const SNOWFLAKE = /^\d{15,25}$/;

const getDefinition = (key) => {
  const definition = settings.byKey.get(key);
  if (!definition) throw new Error(`Unknown setting "${key}"`);
  return definition;
};

const runtimeValue = (definition) =>
  definition.ticketType
    ? config.ticketTypeConfig[definition.ticketType].categoryId
    : config[definition.key];

const displayValue = (definition) => settings.toDisplay(definition, runtimeValue(definition));

const formatValue = (definition, value) => {
  if (value === undefined || value === null || value === "") return "not set";
  switch (definition.type) {
    case "role":
      return `<@&${value}>`;
    case "channel":
    case "category":
      return `<#${value}>`;
    case "user":
      return `<@${value}>`;
    case "userList":
      return value.length ? value.map((id) => `<@${id}>`).join(" ") : "nobody";
    case "boolean":
      return value ? "on" : "off";
    case "select": {
      const option = definition.options.find((candidate) => candidate.value === value);
      return option ? option.label : String(value);
    }
    case "longText":
      if (!value) return "empty";
      return value.length > 80 ? `${value.slice(0, 79)}…` : value;
    case "roleList":
      return value.length ? value.map((id) => `<@&${id}>`).join(" ") : "none";
    case "channelList":
      return value.length ? value.map((id) => `<#${id}>`).join(" ") : "none";
    case "wordList":
      return value.length ? value.join(", ") : "none";
    default:
      return String(value);
  }
};

const MAX_LIST_ITEMS = 50;
const MAX_WORD_LENGTH = 60;

const normalize = (definition, value) => {
  if (definition.type === "longText" && typeof value === "string") return value.trim();
  if (definition.type !== "wordList" || !Array.isArray(value)) return value;
  const words = value.map((word) => String(word).trim().toLowerCase()).filter(Boolean);
  return [...new Set(words)];
};

const validate = (definition, value) => {
  switch (definition.type) {
    case "role":
    case "channel":
    case "category":
    case "user":
      if (typeof value !== "string" || !SNOWFLAKE.test(value))
        return "That is not a valid Discord ID.";
      return null;
    case "userList":
      if (!Array.isArray(value) || value.length < 1 || value.length > 10) {
        return "Pick between 1 and 10 users.";
      }
      return value.every((id) => SNOWFLAKE.test(id)) ? null : "One of those is not a valid user.";
    case "boolean":
      return typeof value === "boolean" ? null : "Choose on or off.";
    case "longText":
      if (typeof value !== "string" || !value) return "Write the text first, or use Reset to clear it.";
      return value.length <= definition.max ? null : `At most ${definition.max} characters.`;
    case "select":
      return definition.options.some((option) => option.value === value)
        ? null
        : "Choose one of the listed options.";
    case "roleList":
    case "channelList":
      if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS) {
        return `Pick at most ${MAX_LIST_ITEMS} items.`;
      }
      return value.every((id) => typeof id === "string" && SNOWFLAKE.test(id))
        ? null
        : "One of those is not a valid Discord ID.";
    case "wordList":
      if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS) {
        return `Add at most ${MAX_LIST_ITEMS} words.`;
      }
      return value.every((word) => word.length > 0 && word.length <= MAX_WORD_LENGTH)
        ? null
        : `Each word can be at most ${MAX_WORD_LENGTH} characters.`;
    case "number": {
      if (!Number.isInteger(value)) return "Enter a whole number.";
      if (value < definition.min || value > definition.max) {
        return `Enter a number between ${definition.min} and ${definition.max}.`;
      }
      if (
        definition.key === "XP_MIN_GAIN" &&
        value > displayValue(settings.byKey.get("XP_MAX_GAIN"))
      ) {
        return "The minimum can't be higher than the maximum.";
      }
      if (
        definition.key === "XP_MAX_GAIN" &&
        value < displayValue(settings.byKey.get("XP_MIN_GAIN"))
      ) {
        return "The maximum can't be lower than the minimum.";
      }
      return null;
    }
    case "url":
      try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:"
          ? null
          : "The link must start with https://";
      } catch {
        return "That is not a valid link.";
      }
    default:
      return "Unsupported setting type.";
  }
};

const describe = (key) => {
  const definition = getDefinition(key);
  const value = displayValue(definition);
  const base = settings.baseValue(definition, config);
  return {
    definition,
    value,
    text: formatValue(definition, value),
    source: config.sources[key],
    baseText: formatValue(definition, settings.toDisplay(definition, base.stored)),
    baseSource: base.source
  };
};

const setSetting = (key, rawValue) => {
  const definition = getDefinition(key);
  const value = normalize(definition, rawValue);
  const problem = validate(definition, value);
  if (problem) throw new Error(problem);

  const oldText = formatValue(definition, displayValue(definition));
  const store = settings.ensureLoaded();
  store.overrides[key] = value;
  settings.saveStore();
  config.refresh();
  return { oldText, newText: formatValue(definition, displayValue(definition)) };
};

const resetSetting = (key) => {
  const definition = getDefinition(key);
  const oldText = formatValue(definition, displayValue(definition));
  const store = settings.ensureLoaded();
  delete store.overrides[key];
  settings.saveStore();
  config.refresh();
  return { oldText, newText: formatValue(definition, displayValue(definition)) };
};

const listBySection = (sectionId) => settings.DEFINITIONS.filter((d) => d.section === sectionId);

module.exports = {
  getDefinition,
  describe,
  validate,
  normalize,
  setSetting,
  resetSetting,
  formatValue,
  displayValue,
  listBySection,
  sections: settings.SECTIONS
};
