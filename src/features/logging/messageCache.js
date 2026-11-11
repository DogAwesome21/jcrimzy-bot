"use strict";

const { BoundedMap } = require("../../utils/BoundedMap");
const messageCache = new BoundedMap(5000);

module.exports = { messageCache };
