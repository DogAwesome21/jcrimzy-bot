"use strict";

const { MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const { COLORS } = require("../../constants/colors");
const config = require("../../config/index");
const { recordCase } = require("../../features/moderation/cases");
const { checkBanTargetEligibility } = require("../../features/moderation/warnings");
const { sendActionLog } = require("../../services/actionLog");
const { memberHasRole } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");
const { timestampNow } = require("../../utils/time");

module.exports = {
  id: "warnbanmodal:",
  matches: (interaction) =>
    interaction.isModalSubmit() && interaction.customId.startsWith("warnbanmodal:"),
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    const [, moderatorId, targetUserId] = interaction.customId.split(":");
    if (!moderatorId || !targetUserId) {
      await interaction.reply({
        content: "Invalid ban modal submission.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.user.id !== moderatorId) {
      await interaction.reply({
        content: "Only the moderator who ran `/warn` can submit this ban.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!memberHasRole(interaction, config.staffRoleId)) {
      await interaction.reply({
        content: "You need the staff team role to submit this ban.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const banReason = interaction.fields.getTextInputValue("warnban:reason").trim();
    if (!banReason) {
      await interaction.reply({
        content: "You must provide a reason to ban this member.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const moderatorMember =
      interaction.member && interaction.member.roles
        ? interaction.member
        : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    const problem = moderatorMember
      ? await checkBanTargetEligibility(interaction.guild, moderatorMember, targetUserId)
      : "Could not verify your permissions in this server.";

    if (problem) {
      await interaction.editReply({ content: problem });
      return;
    }

    const targetUser = await interaction.client.users.fetch(targetUserId).catch(() => null);
    const auditReason = `${banReason} (3rd strike via /warn by ${interaction.user.tag})`.slice(
      0,
      512
    );

    try {
      await interaction.guild.members.ban(targetUserId, { reason: auditReason });
    } catch (error) {
      await interaction.editReply({
        content: `Failed to ban <@${targetUserId}>: ${error.message || "Unknown error"}`
      });
      return;
    }

    const banCase = recordCase({
      type: "ban",
      userId: targetUserId,
      userName: targetUser ? targetUser.tag : null,
      moderatorId: interaction.user.id,
      moderatorName: interaction.user.tag,
      reason: banReason,
      source: "command"
    });

    const banEmbed = createCoolEmbed({
      user: interaction.user,
      color: COLORS.danger,
      title: "Member Banned (3rd Strike)",
      description: `<@${targetUserId}> has been banned after reaching 3 strikes.`,
      fields: [
        { name: "Reason", value: banReason },
        { name: "Moderator", value: `<@${interaction.user.id}>`, inline: true },
        ...(banCase ? [{ name: "Case", value: `#${banCase.number}`, inline: true }] : []),
        { name: "Time", value: timestampNow(), inline: false }
      ],
      thumbnail: targetUser ? targetUser.displayAvatarURL({ size: 256 }) : undefined
    });

    if (interaction.channel && interaction.channel.isTextBased()) {
      await interaction.channel
        .send(withBrandAssets({ embeds: [banEmbed] }))
        .catch((error) => console.error("Ban confirmation send failed:", error));
    }

    await sendActionLog({
      executor: interaction.user,
      type: "ban",
      guild: interaction.guild,
      title: "Member Banned (3rd Strike)",
      description: `<@${targetUserId}> was banned by <@${interaction.user.id}> after 3rd strike.`,
      thumbnail: targetUser ? targetUser.displayAvatarURL({ size: 256 }) : undefined,
      fields: [
        { name: "Target", value: `<@${targetUserId}> \`${targetUserId}\``, inline: true },
        { name: "Reason", value: banReason, inline: true },
        ...(banCase ? [{ name: "Case", value: `#${banCase.number}`, inline: true }] : [])
      ]
    });

    await interaction.editReply({
      content: `Banned <@${targetUserId}> for: **${banReason}**${banCase ? ` (Case #${banCase.number})` : ""}.`
    });
  }
};
