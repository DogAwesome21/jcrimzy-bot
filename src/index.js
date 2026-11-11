"use strict";

const path = require("node:path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const { validateConfig } = require("./config/validate");

const start = async () => {
  const validation = validateConfig();
  for (const warning of validation.warnings) console.warn(`[config] ${warning}`);
  if (!validation.ok) {
    for (const error of validation.errors) console.error(`[config] ${error}`);
    process.exit(1);
  }

  const config = require("./config");
  const { buildApp } = require("./app");
  const { stopGiveawayWatcher } = require("./features/giveaways/giveaways");
  const { stopReminderWatcher } = require("./features/reminders/reminders");
  const { stopWebSync } = require("./services/webSync");

  let app;
  try {
    app = buildApp();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  const { client } = app;

  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled promise rejection:", reason);
  });
  process.on("uncaughtException", (error) => {
    console.error("Uncaught exception:", error);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down...`);
    stopGiveawayWatcher();
    stopReminderWatcher();
    stopWebSync();
    try {
      await client.destroy();
    } catch (error) {
      console.error("Error while closing the Discord client:", error);
    }
    process.exit(0);
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  try {
    await client.login(config.token);
  } catch (error) {
    console.error("Failed to login to Discord:", error);
    process.exit(1);
  }
};

module.exports = { start };
