"use strict";

const path = require("node:path");

const ROOT_DIR = path.resolve(__dirname, "..", "..");

const DATA_DIR = process.env.BOT_DATA_DIR
  ? path.resolve(process.env.BOT_DATA_DIR)
  : path.join(ROOT_DIR, "data");

module.exports = { ROOT_DIR, DATA_DIR };
