"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  MessageFlags
} = require("discord.js");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const websiteApi = require("../../services/websiteApi");
const { publicSiteUrl } = require("../../services/webSync/notifications");
const { createCoolEmbed } = require("../../utils/embeds");

const data = new SlashCommandBuilder()
  .setName("verify")
  .setDescription("Verify your jcrimzy.com account and sync your Discord roles.")
  .addStringOption((opt) =>
    opt
      .setName("code")
      .setDescription("Optional one-time verification code from your dashboard")
      .setMaxLength(64)
      .setRequired(false)
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command inside the Jcrimzy Events server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!websiteApi.isConfigured()) {
      await interaction.reply({
        content: "Website integration is not enabled on this bot right now.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const code = interaction.options.getString("code")?.trim() || undefined;
    try {
      const verified = await websiteApi.verifyUser(interaction.user.id, code);

      let syncedRoles = [];
      try {
        const member =
          interaction.member && interaction.member.roles && interaction.member.roles.cache
            ? interaction.member
            : await interaction.guild.members.fetch(interaction.user.id);
        const roleIds = [...member.roles.cache.keys()].filter(
          (id) => id !== interaction.guild.id
        );
        const syncRes = await websiteApi.syncRoles(interaction.user.id, roleIds, true);
        syncedRoles = syncRes.roles || [];
      } catch {
        // Role sync is best-effort if roles:sync scope isn't enabled on the token
      }

      const fields = [
        {
          name: "Website Account",
          value: verified.user?.username ? `@${verified.user.username}` : interaction.user.tag,
          inline: true
        }
      ];
      if (syncedRoles.length) {
        fields.push({ name: "Synced Roles", value: syncedRoles.join(", "), inline: true });
      }

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel("Open Dashboard")
          .setStyle(ButtonStyle.Link)
          .setURL(`${publicSiteUrl()}/dashboard`)
      );

      await interaction.editReply({
        embeds: [
          createCoolEmbed({
            title: "Website Account Verified",
            description: "Your Discord membership and website account are verified and up to date.",
            color: COLORS.success,
            thumbnail: config.rulesThumbnailUrl,
            fields
          })
        ],
        components: [row]
      });
    } catch (error) {
      const hint =
        error.status === 404
          ? `\nSign in at ${publicSiteUrl()}/login first so your account exists on the website.`
          : "";
      await interaction.editReply({
        content: `Verification failed: ${error.message}${hint}`
      });
    }
  }
};
