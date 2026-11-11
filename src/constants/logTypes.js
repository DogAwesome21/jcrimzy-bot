"use strict";

const { COLORS } = require("./colors");

const LOG_TYPES = Object.freeze({
  create: { emoji: "➕", color: COLORS.success },
  delete: { emoji: "🗑️", color: COLORS.danger },
  update: { emoji: "✏️", color: COLORS.info },
  join: { emoji: "📥", color: COLORS.success },
  leave: { emoji: "📤", color: COLORS.danger },
  ban: { emoji: "🔨", color: COLORS.danger },
  unban: { emoji: "🔓", color: COLORS.success },
  timeout: { emoji: "⏳", color: COLORS.warning },
  message: { emoji: "💬", color: COLORS.info },
  voice: { emoji: "🔊", color: COLORS.info },
  moderation: { emoji: "🛡️", color: COLORS.moderation },
  security: { emoji: "🚨", color: COLORS.danger },
  warning: { emoji: "⚠️", color: COLORS.warning },
  info: { emoji: "ℹ️", color: COLORS.info }
});

module.exports = { LOG_TYPES };
