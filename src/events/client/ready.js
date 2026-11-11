"use strict";

const config = require("../../config");
const { applyPresence } = require("../../services/presence");
const { fetchGuildInvitesToCache } = require("../../features/invites/invites");
const { startGiveawayWatcher } = require("../../features/giveaways/giveaways");
const { startReminderWatcher } = require("../../features/reminders/reminders");
const { startWebSync } = require("../../services/webSync");
const { startDataCleanup } = require("../../features/maintenance/dataCleanup");

module.exports = {
  name: "clientReady",
  once: true,

  async execute(client) {
    console.log(`Logged in as ${client.user.tag}`);
    applyPresence(client);

    try {
      if (config.guildId) {
        const guild = await client.guilds.fetch(config.guildId);
        await fetchGuildInvitesToCache(guild);
      } else {
        for (const guild of client.guilds.cache.values()) {
          await fetchGuildInvitesToCache(guild);
        }
      }
    } catch (error) {
      console.error("Failed to prime the invite cache:", error);
    }

    startGiveawayWatcher();
    startReminderWatcher();
    startDataCleanup();
    startWebSync(client);

    for (const guild of client.guilds.cache.values()) {
      try {
        await guild.members.fetch();
      } catch (error) {
        console.error(`Could not cache members of ${guild.name}:`, error.message);
      }
    }
  }
};
