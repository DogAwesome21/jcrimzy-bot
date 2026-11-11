"use strict";

let activeClient = null;

const setClient = (client) => {
  activeClient = client;
};

const getClient = () => {
  if (!activeClient) {
    throw new Error("Discord client has not been created yet (setClient was not called).");
  }
  return activeClient;
};

module.exports = { setClient, getClient };
