"use strict";

const buildExecutorFooter = (executor, { guild = null } = {}) => {
  const user = executor && executor.user ? executor.user : executor;
  if (user && user.id) {
    return {
      text: `${user.username} • ${user.id}`,
      iconURL: user.displayAvatarURL({ size: 64 })
    };
  }
  const iconURL = guild && typeof guild.iconURL === "function" ? guild.iconURL({ size: 64 }) : null;
  return iconURL ? { text: "Executor unknown", iconURL } : { text: "Executor unknown" };
};

module.exports = { buildExecutorFooter };
