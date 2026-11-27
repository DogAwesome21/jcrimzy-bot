"use strict";

const { createGamblingModule } = require("../../gambling/module");
const config = require("../config");

const gamblingModule = createGamblingModule({
  ownerRoleId: () => config.ownerRoleId,
  sudoRoleIds: () => config.sudoRoleIds,
  rulesThumbnailUrl: config.rulesThumbnailUrl,
  moderationLogChannelId: config.moderationLogChannelId,
  dataFile: config.gamblingDataFile,
  defaultGamblingChannelId: config.gamblingChannelId
});

module.exports = { gamblingModule };
