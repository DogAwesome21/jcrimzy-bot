"use strict";

const { PermissionFlagsBits, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("untimeoutall")
  .setDescription("Remove timeout from every currently timed out member.")
  .setDefaultMemberPermissions(null);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const botMember = interaction.guild.members.me || (await interaction.guild.members.fetchMe());
    if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.editReply({
        content: "I need the **Moderate Members** permission to remove timeouts."
      });
      return;
    }

    await interaction.guild.members.fetch();
    const timedOutMembers = interaction.guild.members.cache.filter(
      (member) =>
        !member.user.bot &&
        member.communicationDisabledUntilTimestamp &&
        member.communicationDisabledUntilTimestamp > Date.now()
    );

    if (!timedOutMembers.size) {
      await interaction.editReply({
        content: "No members are currently timed out."
      });
      return;
    }

    let removed = 0;
    let failed = 0;

    for (const member of timedOutMembers.values()) {
      try {
        await member.timeout(null, `Bulk untimeout by ${interaction.user.tag} (/untimeoutall)`);
        removed += 1;
      } catch {
        failed += 1;
      }
    }

    await interaction.editReply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "Timeouts Cleared",
          color: COLORS.brand,
          description: `Processed **${timedOutMembers.size}** timed out members.`,
          fields: [
            { name: "Removed", value: `${removed}`, inline: true },
            { name: "Failed", value: `${failed}`, inline: true },
            { name: "Moderator", value: `<@${interaction.user.id}>`, inline: true }
          ]
        })
      ]
    });

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/untimeoutall used by <@${interaction.user.id}>`,
      fields: [
        { name: "Removed", value: `${removed}`, inline: true },
        { name: "Failed", value: `${failed}`, inline: true }
      ]
    });
    return;
  }
};
