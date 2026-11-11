"use strict";

const { AttachmentBuilder, SlashCommandBuilder, MessageFlags } = require("discord.js");

const data = new SlashCommandBuilder()
  .setName("rolelist")
  .setDescription("Show all members who have a specific role.")
  .setDefaultMemberPermissions(null)
  .addRoleOption((option) =>
    option.setName("role").setDescription("Role to list members for").setRequired(true)
  );

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const role = interaction.options.getRole("role", true);

    await interaction.deferReply();
    let cacheMayBeIncomplete = false;
    let cacheTimeoutId = null;
    await Promise.race([
      interaction.guild.members.fetch(),
      new Promise((resolve) => {
        cacheTimeoutId = setTimeout(() => {
          cacheMayBeIncomplete = true;
          resolve(null);
        }, 8000);
      })
    ]).catch(() => {
      cacheMayBeIncomplete = true;
    });
    if (cacheTimeoutId) clearTimeout(cacheTimeoutId);

    const liveRole = interaction.guild.roles.cache.get(role.id) || role;

    const members = liveRole.members
      .map((member) => member)
      .sort((a, b) => a.user.username.localeCompare(b.user.username));

    const lines = members.map((member) => `@${member.user.username}`);
    const fileBody = lines.join("\n");
    const safeRoleName =
      role.name
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "role";

    const fileName = cacheMayBeIncomplete
      ? `${safeRoleName}-members-partial.txt`
      : `${safeRoleName}-members.txt`;

    const file = new AttachmentBuilder(Buffer.from(fileBody, "utf8"), {
      name: fileName
    });

    await interaction.editReply({
      files: [file]
    });
    return;
  }
};
