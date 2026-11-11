"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("userinfo")
  .setDescription("Show detailed info about a member.")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Member to inspect (defaults to yourself)")
      .setRequired(false)
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const targetUser = interaction.options.getUser("user") || interaction.user;
    const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    const freshUser = await interaction.client.users
      .fetch(targetUser.id, { force: true })
      .catch(() => targetUser);
    const badges = freshUser.flags ? freshUser.flags.toArray() : [];

    const roleList = member
      ? member.roles.cache
          .filter((role) => role.id !== interaction.guild.id)
          .sort((a, b) => b.position - a.position)
          .first(10)
          .map((role) => `<@&${role.id}>`)
          .join(", ")
      : "";

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: `${targetUser.username} • User Info`,
          color: COLORS.brand,
          thumbnail: targetUser.displayAvatarURL({ size: 256 }),
          fields: [
            { name: "User", value: `${targetUser}`, inline: true },
            { name: "User ID", value: targetUser.id, inline: true },
            {
              name: "Created",
              value: `<t:${Math.floor(targetUser.createdTimestamp / 1000)}:F>`,
              inline: true
            },
            {
              name: "Joined Server",
              value:
                member && member.joinedTimestamp
                  ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>`
                  : "Unknown",
              inline: true
            },
            {
              name: "Badges",
              value: badges.length ? badges.join(", ") : "None visible",
              inline: false
            },
            {
              name: "Top Roles",
              value: roleList || "No roles",
              inline: false
            }
          ]
        })
      ]
    });
    return;
  }
};
