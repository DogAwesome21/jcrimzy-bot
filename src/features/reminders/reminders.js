"use strict";

const { withBrandAssets } = require("../../../brand-assets");
const { getClient } = require("../../client/instance");
const config = require("../../config/index");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");

const { createSafeInterval } = require("../../utils/scheduler");
const { COLORS } = require("../../constants/colors");

let reminderWatcher = null;

const startReminderWatcher = () => {
  if (reminderWatcher) clearInterval(reminderWatcher);
  reminderWatcher = createSafeInterval(
    "reminder-watcher",
    async () => {
      if (!Array.isArray(botState.reminders) || !botState.reminders.length) return;
      const now = Date.now();
      let changed = false;

      for (const reminder of botState.reminders) {
        if (reminder.sent || reminder.remindAt > now) continue;
        reminder.sent = true;
        changed = true;

        const guild =
          getClient().guilds.cache.get(reminder.guildId) ||
          (await getClient()
            .guilds.fetch(reminder.guildId)
            .catch(() => null));

        const channel = guild
          ? await guild.channels.fetch(reminder.channelId).catch(() => null)
          : null;

        if (channel && channel.isTextBased()) {
          await channel
            .send(
              withBrandAssets({
                content: `<@${reminder.userId}>`,
                embeds: [
                  createCoolEmbed({
                    title: "⏰ Reminder",
                    description: reminder.message,
                    color: COLORS.brand,
                    thumbnail: config.rulesThumbnailUrl,
                    fields: [
                      { name: "Set", value: `<t:${Math.floor(reminder.createdAt / 1000)}:R>` }
                    ]
                  })
                ],
                allowedMentions: { users: [reminder.userId] }
              })
            )
            .catch(() => null);
        } else {
          const user = await getClient()
            .users.fetch(reminder.userId)
            .catch(() => null);
          if (user) {
            await user
              .send(
                withBrandAssets({
                  embeds: [
                    createCoolEmbed({
                      title: "⏰ Reminder",
                      description: reminder.message,
                      color: COLORS.brand,
                      thumbnail: config.rulesThumbnailUrl
                    })
                  ]
                })
              )
              .catch(() => null);
          }
        }
      }

      if (changed) {
        botState.reminders = botState.reminders.filter((reminder) => !reminder.sent);
        saveBotState(botState);
      }
    },
    10000
  );
};

const stopReminderWatcher = () => {
  if (reminderWatcher) clearInterval(reminderWatcher);
  reminderWatcher = null;
};

module.exports = { startReminderWatcher, stopReminderWatcher };
