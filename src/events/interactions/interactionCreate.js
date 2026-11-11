"use strict";

const { patchInteractionBranding } = require("../../../brand-assets");
const { routeInteraction } = require("../../services/interactionRouter");

module.exports = {
  name: "interactionCreate",
  once: false,

  async execute(client, interaction) {
    patchInteractionBranding(interaction);
    await routeInteraction(client, interaction);
  }
};
