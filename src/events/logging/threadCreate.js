"use strict";

const { sendActionLog } = require("../../services/actionLog");
const fmt = require("../../services/logFormat");

module.exports = {
  name: "threadCreate",
  once: false,
  async execute(client, thread, newlyCreated) {

    if (!newlyCreated || !thread.guild) return;
    const owner = thread.ownerId
      ? await client.users.fetch(thread.ownerId).catch(() => null)
      : null;
    if (owner && owner.bot) return;

    await sendActionLog({
      guild: thread.guild,
      type: "create",
      executor: owner,
      title: "Thread Created",
      description: `${owner ? `${owner} created` : "Someone created"} the thread ${thread}.`,
      fields: [
        { name: "Thread", value: `${thread}\n${fmt.code(thread.id)}`, inline: true },
        {
          name: "Parent channel",
          value: thread.parent ? `${thread.parent}` : "Unknown",
          inline: true
        },
        {
          name: "Auto-archive after",
          value: thread.autoArchiveDuration
            ? fmt.describeDuration(thread.autoArchiveDuration * 60000)
            : "Unknown",
          inline: true
        }
      ]
    });
  }
};
