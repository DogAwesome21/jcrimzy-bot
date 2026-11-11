"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getInviteCount, getSortedInviteEntries } = require("../../features/invites/invites");
const { getMemberWarningCount } = require("../../features/moderation/warnings");
const { getLevelFromXp, getSortedXpEntries, getXpData } = require("../../features/xp/xp");
const { gamblingModule } = require("../../services/gambling");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("profile")
  .setDescription("Show combined XP/invite profile and optional economy profile.")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Member to inspect (defaults to yourself)")
      .setRequired(false)
  )
  .addStringOption((option) =>
    option
      .setName("view")
      .setDescription("Profile view mode")
      .setRequired(false)
      .addChoices(
        { name: "Combined", value: "combined" },
        { name: "Economy Only", value: "economy" },
        { name: "Classic (XP/Invites)", value: "classic" }
      )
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

    const profileView = interaction.options.getString("view") || "combined";
    if (profileView === "economy") {
      const handledByGamblingProfile = await gamblingModule.handleChatInput(interaction);
      if (handledByGamblingProfile) return;
    }

    const targetUser = interaction.options.getUser("user") || interaction.user;
    const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    const xpData = getXpData(interaction.guildId, targetUser.id);
    const level = getLevelFromXp(xpData.xp);
    const inviteCount = getInviteCount(interaction.guildId, targetUser.id);
    const warningCount = getMemberWarningCount(interaction.guildId, targetUser.id);
    const xpRank =
      getSortedXpEntries(interaction.guildId).findIndex((entry) => entry.userId === targetUser.id) +
      1;
    const inviteRank =
      getSortedInviteEntries(interaction.guildId).findIndex(
        (entry) => entry.userId === targetUser.id
      ) + 1;
    const profileFields = [
      { name: "Level", value: `${level}`, inline: true },
      { name: "XP", value: `${xpData.xp}`, inline: true },
      { name: "XP Rank", value: xpRank > 0 ? `#${xpRank}` : "N/A", inline: true },
      { name: "Invites", value: `${inviteCount}`, inline: true },
      {
        name: "Invite Rank",
        value: inviteRank > 0 ? `#${inviteRank}` : "N/A",
        inline: true
      },
      { name: "Warnings", value: `${warningCount}`, inline: true },
      {
        name: "Joined",
        value:
          member && member.joinedTimestamp
            ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>`
            : "Unknown",
        inline: false
      }
    ];

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: `${targetUser.username} • Jcrimzy Profile`,
          color: COLORS.brand,
          thumbnail: targetUser.displayAvatarURL({ size: 256 }),
          fields: profileFields
        })
      ]
    });
    return;
  }
};
