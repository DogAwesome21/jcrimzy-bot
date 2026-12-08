"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  SlashCommandBuilder
} = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const { recordCase } = require("../../features/moderation/cases");
const {
  applyWarnStrikeRoles,
  getMemberWarningCount,
  setMemberWarningCount
} = require("../../features/moderation/warnings");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { timestampNow } = require("../../utils/time");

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
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser("username", true);
    const reason = interaction.options.getString("reason", true);
    const attachment = interaction.options.getAttachment("attachment");
    const guildWarnCount = getMemberWarningCount(interaction.guildId, targetUser.id) + 1;
    setMemberWarningCount(interaction.guildId, targetUser.id, guildWarnCount);
    saveBotState(botState);

    const strikeRoleStatus = await applyWarnStrikeRoles(
      interaction.guild,
      targetUser.id,
      guildWarnCount,
      interaction.user.tag
    );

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
        { name: "Strike Role", value: strikeRoleStatus, inline: true },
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

    let postedInChannel = false;
    if (interaction.channel && interaction.channel.isTextBased()) {
      try {
        await interaction.channel.send(withBrandAssets({ embeds: [warnEmbed] }));
        postedInChannel = true;
      } catch (error) {
        console.error("Warn channel send failed:", error);
      }
    }

    if (interaction.channelId !== config.moderationLogChannelId) {
      const logChannel = await interaction.guild.channels
        .fetch(config.moderationLogChannelId)
        .catch(() => null);
      if (logChannel && logChannel.isTextBased()) {
        await logChannel
          .send(withBrandAssets({ embeds: [warnEmbed] }))
          .catch((error) => console.error("Warn log send failed:", error));
      }
    }

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/warn used by <@${interaction.user.id}>`,
      fields: [
        { name: "Target", value: `<@${targetUser.id}>`, inline: true },
        { name: "Total Warnings", value: `${guildWarnCount}`, inline: true },
        { name: "Strike Role", value: strikeRoleStatus, inline: true }
      ]
    });

    if (guildWarnCount >= 3) {
      const banPromptEmbed = createCoolEmbed({
        user: interaction.user,
        color: COLORS.danger,
        title: "3rd Strike Reached — Ban Member?",
        description: [
          `<@${targetUser.id}> now has **${guildWarnCount}** warnings.`,
          "Click **Ban Member** to enter a reason and ban them, or **Don't Ban** to keep this as a warning only."
        ].join("\n"),
        fields: [
          { name: "Latest Warn Reason", value: reason, inline: false },
          {
            name: "Channel Confirmation",
            value: postedInChannel
              ? `Sent in <#${interaction.channelId}>`
              : `Could not send in <#${interaction.channelId}> (check channel permissions)`,
            inline: false
          }
        ],
        thumbnail: targetUser.displayAvatarURL({ size: 256 })
      });

      const banPromptRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`warnban:open:${interaction.user.id}:${targetUser.id}`)
          .setLabel("Ban Member")
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`warnban:dismiss:${interaction.user.id}:${targetUser.id}`)
          .setLabel("Don't Ban")
          .setStyle(ButtonStyle.Secondary)
      );

      await interaction.editReply(
        withBrandAssets({
          embeds: postedInChannel ? [banPromptEmbed] : [warnEmbed, banPromptEmbed],
          components: [banPromptRow]
        })
      );
      return;
    }

    if (postedInChannel) {
      await interaction.editReply({
        content: `Warned <@${targetUser.id}> (Warning #${guildWarnCount} — ${strikeRoleStatus}). Confirmation sent in <#${interaction.channelId}>.`
      });
    } else {
      await interaction.editReply(
        withBrandAssets({
          content: `Warned <@${targetUser.id}> (Warning #${guildWarnCount} — ${strikeRoleStatus}). Could not post in <#${interaction.channelId}>, showing confirmation here instead.`,
          embeds: [warnEmbed]
        })
      );
    }
  }
};
