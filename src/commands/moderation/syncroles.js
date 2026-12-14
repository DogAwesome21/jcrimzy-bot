"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const websiteApi = require("../../services/websiteApi");
const { createCoolEmbed } = require("../../utils/embeds");

const data = new SlashCommandBuilder()
  .setName("syncroles")
  .setDescription("Sync a Discord member's roles to their jcrimzy.com account.")
  .setDefaultMemberPermissions(null)
  .addUserOption((opt) =>
    opt.setName("member").setDescription("Member whose roles to sync").setRequired(true)
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    if (!websiteApi.isConfigured()) {
      await interaction.reply({
        content: "Website integration is not configured on this bot.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const target = interaction.options.getUser("member", true);
    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    const roleIds = member
      ? [...member.roles.cache.keys()].filter((id) => id !== interaction.guild.id)
      : [];

    try {
      const res = await websiteApi.syncRoles(target.id, roleIds, Boolean(member));
      await interaction.editReply({
        embeds: [
          createCoolEmbed({
            title: "Website Roles Synced",
            description: `Synced Discord roles for ${target}.`,
            color: COLORS.success,
            thumbnail: config.rulesThumbnailUrl,
            fields: [
              {
                name: "Active Website Roles",
                value: res.roles && res.roles.length ? res.roles.join(", ") : "None",
                inline: false
              },
              {
                name: "Added",
                value: String(res.added ?? 0),
                inline: true
              },
              {
                name: "Removed",
                value: String(res.removed ?? 0),
                inline: true
              }
            ]
          })
        ]
      });
    } catch (error) {
      await interaction.editReply({
        content: `Could not sync roles: ${error.message}`
      });
    }
  }
};
