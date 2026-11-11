"use strict";

const { sendActionLog } = require("../../services/actionLog");
const fmt = require("../../services/logFormat");

const avatarOf = (user) => user.displayAvatarURL({ size: 512 });

const sharedGuilds = (client, user) =>
  [...client.guilds.cache.values()].filter((guild) => guild.members.cache.has(user.id));

module.exports = {
  name: "userUpdate",
  once: false,
  async execute(client, oldUser, newUser) {
    if (newUser.bot) return;

    const entries = [];

    if (oldUser.avatar !== newUser.avatar) {
      const before = avatarOf(oldUser);
      const after = avatarOf(newUser);
      entries.push({
        title: newUser.avatar ? "Avatar Changed" : "Avatar Removed",
        description: `${newUser} ${newUser.avatar ? "changed" : "removed"} their avatar.`,
        thumbnail: before,
        image: after,
        fields: [
          { name: "Before", value: fmt.link("Previous avatar", before), inline: true },
          { name: "After", value: fmt.link("New avatar", after), inline: true }
        ]
      });
    }

    if (oldUser.username !== newUser.username) {
      entries.push({
        title: "Username Changed",
        description: `${newUser} changed their username.`,
        thumbnail: avatarOf(newUser),
        fields: fmt.beforeAfter(oldUser.username, newUser.username)
      });
    }

    if (oldUser.globalName !== newUser.globalName) {
      entries.push({
        title: "Display Name Changed",
        description: `${newUser} changed their display name.`,
        thumbnail: avatarOf(newUser),
        fields: fmt.beforeAfter(oldUser.globalName, newUser.globalName)
      });
    }

    if (!entries.length) return;

    for (const guild of sharedGuilds(client, newUser)) {
      for (const entry of entries) {
        await sendActionLog({
          guild,
          type: "update",
          executor: newUser,
          ...entry,
          fields: [fmt.userField(newUser), ...entry.fields]
        });
      }
    }
  }
};
