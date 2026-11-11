"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { recordCase } = require("../../features/moderation/cases");
const {
  getMemberWarningCount,
  setMemberWarningCount
} = require("../../features/moderation/warnings");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { timestampNow } = require("../../utils/time");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("warn")
  .setDescription("Warn a member and log it.")
  .setDefaultMemberPermissions(null)
  .addUserOption((option) =>
    option.setName("username").setDescription("Member to warn").setRequired(true)
  )
  .addStringOption((option) =>
    option.setName("reason").setDescription("Reason for the warning").setRequired(true)
  )
  .addAttachmentOption((option) =>
    option.setName("attachment").setDescription("Optional evidence attachment").setRequired(false)
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    const targetUser = interaction.options.getUser("username", true);
    const reason = interaction.options.getString("reason", true);
    const attachment = interaction.options.getAttachment("attachment");
    const guildWarnCount = getMemberWarningCount(interaction.guildId, targetUser.id) + 1;
    setMemberWarningCount(interaction.guildId, targetUser.id, guildWarnCount);
    saveBotState(botState);

    const warnCase = recordCase({
      type: "warn",
      userId: targetUser.id,
      userName: targetUser.tag,
      moderatorId: interaction.user.id,
      moderatorName: interaction.user.tag,
      reason,
      source: "command"
    });

    const warnEmbed = createCoolEmbed({
      user: interaction.user,
      color: COLORS.warning,
      title: "Member Warned",
      description: `<@${targetUser.id}> has been warned.`,
      fields: [
        { name: "Reason", value: reason },
        { name: "Moderator", value: `<@${interaction.user.id}>`, inline: true },
        { name: "Total Warnings", value: `${guildWarnCount}`, inline: true },
        ...(warnCase ? [{ name: "Case", value: `#${warnCase.number}`, inline: true }] : []),
        { name: "Time", value: timestampNow(), inline: false }
      ],
      thumbnail: targetUser.displayAvatarURL({ size: 256 })
    });
    if (attachment && attachment.contentType && attachment.contentType.startsWith("image/")) {
      warnEmbed.setImage(attachment.url);
    } else if (attachment) {
      warnEmbed.addFields({
        name: "Attachment",
        value: `[Open attachment](${attachment.url})`
      });
    }

    await interaction.reply({ embeds: [warnEmbed] });

    const logChannel = await interaction.guild.channels
      .fetch(config.moderationLogChannelId)
      .catch(() => null);
    if (logChannel && logChannel.isTextBased()) {
      await logChannel
        .send(withBrandAssets({ embeds: [warnEmbed] }))
        .catch((error) => console.error("Warn log send failed:", error));
    }

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/warn used by <@${interaction.user.id}>`,
      fields: [
        { name: "Target", value: `<@${targetUser.id}>`, inline: true },
        { name: "Total Warnings", value: `${guildWarnCount}`, inline: true }
      ]
    });
    return;
  }
};
