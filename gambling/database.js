"use strict";

const fs = require("node:fs");
const path = require("node:path");

const clone = (value) => JSON.parse(JSON.stringify(value));

class GamblingDatabase {
  constructor({ filePath, createGuildDefaults, createProfileDefaults }) {
    this.filePath = filePath;
    this.createGuildDefaults = createGuildDefaults;
    this.createProfileDefaults = createProfileDefaults;
    this.locks = new Map();
    this.data = this.load();
  }

  load() {
    let raw;
    try {
      raw = fs.readFileSync(this.filePath, "utf8");
    } catch (error) {

      if (error && error.code === "ENOENT") return { version: 1, guilds: {} };
      throw new Error(`Cannot read gambling database ${this.filePath}: ${error.message}`);
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid DB object");
      }
    } catch (error) {
      const backup = `${this.filePath}.corrupt-${Date.now()}`;
      try {
        fs.copyFileSync(this.filePath, backup);
      } catch {

      }
      throw new Error(
        `Gambling database ${this.filePath} is invalid (${error.message}). A copy was saved as ` +
          `${backup}. Refusing to start with empty balances; restore or repair the file.`
      );
    }

    if (!parsed.guilds || typeof parsed.guilds !== "object") parsed.guilds = {};
    if (!parsed.version) parsed.version = 1;
    return parsed;
  }

  save() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }

  ensureGuild(guildId) {
    if (!this.data.guilds[guildId]) {
      this.data.guilds[guildId] = this.createGuildDefaults(guildId);
      return this.data.guilds[guildId];
    }

    const guild = this.data.guilds[guildId];
    if (!guild.settings || typeof guild.settings !== "object") guild.settings = {};
    if (!guild.profiles || typeof guild.profiles !== "object") guild.profiles = {};
    if (!Array.isArray(guild.transactions)) guild.transactions = [];
    if (!guild.createdAt) guild.createdAt = Date.now();
    if (!guild.updatedAt) guild.updatedAt = Date.now();
    return guild;
  }

  ensureProfile(guild, userId) {
    if (!guild.profiles[userId]) {
      guild.profiles[userId] = this.createProfileDefaults({
        guildId: guild.guildId,
        userId
      });
      return guild.profiles[userId];
    }

    const profile = guild.profiles[userId];
    if (typeof profile.wallet !== "number") profile.wallet = 0;
    if (typeof profile.bank !== "number") profile.bank = 0;
    if (typeof profile.bankCapacity !== "number") profile.bankCapacity = 0;
    if (!profile.items || typeof profile.items !== "object") profile.items = {};
    if (!profile.cooldowns || typeof profile.cooldowns !== "object") profile.cooldowns = {};
    if (!profile.rewards || typeof profile.rewards !== "object") profile.rewards = {};
    if (!profile.effects || typeof profile.effects !== "object") profile.effects = {};
    if (typeof profile.createdAt !== "number") profile.createdAt = Date.now();
    if (typeof profile.updatedAt !== "number") profile.updatedAt = Date.now();
    return profile;
  }

  async withGuildLock(guildId, mutator) {
    const previousLock = (this.locks.get(guildId) || Promise.resolve()).catch(() => undefined);
    let releaseCurrent;
    const currentLock = new Promise((resolve) => {
      releaseCurrent = resolve;
    });

    this.locks.set(guildId, previousLock.then(() => currentLock));
    await previousLock;

    try {
      const guild = this.ensureGuild(guildId);
      const result = await mutator({
        guild,
        ensureProfile: (userId) => this.ensureProfile(guild, userId)
      });
      guild.updatedAt = Date.now();
      this.save();
      return result;
    } finally {
      releaseCurrent();
      if (this.locks.get(guildId) === currentLock) {
        this.locks.delete(guildId);
      }
    }
  }

  async readGuild(guildId, reader) {
    const guild = this.ensureGuild(guildId);
    return reader(clone(guild));
  }
}

module.exports = {
  GamblingDatabase,
  clone
};
