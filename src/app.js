"use strict";

const { createClient } = require("./client/createClient");
const { loadCommandsStrict } = require("./loaders/commandLoader");
const { loadEventsStrict, registerEvents } = require("./loaders/eventLoader");
const { loadInteractionHandlersStrict } = require("./loaders/interactionLoader");

const buildApp = ({ commandsDir, eventsDir, interactionsDir } = {}) => {
  const client = createClient();

  const { commands } = loadCommandsStrict(commandsDir);
  const { handlers } = loadInteractionHandlersStrict(interactionsDir);
  const { events } = loadEventsStrict(eventsDir);

  client.commands = commands;
  client.interactionHandlers = handlers;
  const listenerCount = registerEvents(client, events);

  return { client, commands, handlers, events, listenerCount };
};

module.exports = { buildApp };
