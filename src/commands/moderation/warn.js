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
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { timestampNow } = require("../../utils/time");

const recentInteractions = new Map();
const DEDUPE_TTL_MS = 60 * 1000;

const markSeenInteraction = (id) => {
  const now = Date.now();
  for (const [key, at] of recentInteractions) {
    if (now - at > DEDUPE_TTL_MS) recentInteractions.delete(key);
  }
  if (recentInteractions.has(id)) return false;
  recentInteractions.set(id, now);
  return true;
};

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
  .addIntegerOption((option) =>
    option
      .setName("strikes")
      .setDescription("Number of strikes to add (defaults to 1)")
      .setRequired(false)
      .addChoices({ name: "1 Strike", value: 1 }, { name: "2 Strikes", value: 2 })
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

    if (interaction.replied || interaction.deferred || !markSeenInteraction(interaction.id)) {
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser("username", true);
    const reason = interaction.options.getString("reason", true);
    const strikesToAdd = interaction.options.getInteger("strikes") || 1;
    const attachment = interaction.options.getAttachment("attachment");
    const guildWarnCount = getMemberWarningCount(interaction.guildId, targetUser.id) + strikesToAdd;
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
        { name: "Strikes Added", value: `${strikesToAdd}`, inline: true },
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

    let loggedInModChannel = false;
    const logChannel = await interaction.guild.channels
      .fetch(config.moderationLogChannelId)
      .catch(() => null);
    if (logChannel && logChannel.isTextBased()) {
      await logChannel
        .send(withBrandAssets({ embeds: [warnEmbed] }))
        .then(() => {
          loggedInModChannel = true;
        })
        .catch((error) => console.error("Warn log send failed:", error));
    }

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
            name: "Moderation Log",
            value: loggedInModChannel
              ? `Logged in <#${config.moderationLogChannelId}>`
              : `Could not log in <#${config.moderationLogChannelId}>`,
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
          embeds: [banPromptEmbed],
          components: [banPromptRow]
        })
      );
      return;
    }

    await interaction.editReply({
      content: loggedInModChannel
        ? `Warned <@${targetUser.id}> (+${strikesToAdd} strike${strikesToAdd === 1 ? "" : "s"}, total: ${guildWarnCount} — ${strikeRoleStatus}). Logged in <#${config.moderationLogChannelId}>.`
        : `Warned <@${targetUser.id}> (+${strikesToAdd} strike${strikesToAdd === 1 ? "" : "s"}, total: ${guildWarnCount} — ${strikeRoleStatus}). Could not post in <#${config.moderationLogChannelId}>.`
    });
  }
};
