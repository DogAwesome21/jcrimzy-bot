"use strict";

const { gamblingModule } = require("../../services/gambling");

module.exports = {
  commands: gamblingModule.commands.map((data) => ({
    data,
    async execute() {}
  }))
};
