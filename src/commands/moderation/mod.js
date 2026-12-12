"use strict";

const { ChannelType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { casesForUser, recordCase } = require("../../features/moderation/cases");
const {
  clearWarnStrikeRoles,
  getMemberWarningCount,
  setMemberWarningCount
} = require("../../features/moderation/warnings");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { describeChannelProblem } = require("../../utils/targetChannel");
const { truncateForEmbed } = require("../../utils/text");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("mod")
  .setDescription("Light moderation tools for staff.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("slowmode")
      .setDescription("Set channel slowmode in seconds.")
      .addIntegerOption((option) =>
        option
          .setName("seconds")
          .setDescription("0 disables slowmode, max 21600")
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(21600)
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Target text channel (defaults to current)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("lock")
      .setDescription("Lock a channel (disable @everyone send permission).")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Target text channel (defaults to current)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("unlock")
      .setDescription("Unlock a channel (enable @everyone send permission).")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Target text channel (defaults to current)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("say")
      .setDescription("Send a bot message in a channel.")
      .addStringOption((option) =>
        option
          .setName("message")
          .setDescription("Message content")
          .setRequired(true)
          .setMaxLength(1800)
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Target text channel (defaults to current)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("warnings")
      .setDescription("View warning count, reasons, and moderators for a member.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("clearwarnings")
      .setDescription("Reset warning count for a member.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("note")
      .setDescription("Add a private moderation note about a member (shown on the website).")
      .addUserOption((option) =>
        option.setName("user").setDescription("Member the note is about").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("note")
          .setDescription("What staff should know")
          .setRequired(true)
          .setMaxLength(1000)
      )
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === "note") {
      const target = interaction.options.getUser("user", true);
      const text = interaction.options.getString("note", true);
      const noteCase = recordCase({
        type: "note",
        userId: target.id,
        userName: target.tag,
        moderatorId: interaction.user.id,
        moderatorName: interaction.user.tag,
        reason: text,
        source: "command"
      });
      if (!noteCase) {
        await interaction.reply({
          content: "The note could not be saved. Please try again.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }
      await interaction.reply({
        content: `Note saved for ${target} as case #${noteCase.number}.`,
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderation Note Added",
        description: `<@${interaction.user.id}> added a note about <@${target.id}> (case #${noteCase.number}).`,
        fields: [{ name: "Note", value: text }]
      });
      return;
    }
    const targetChannel = interaction.options.getChannel("channel") || interaction.channel;

    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        content: "Target must be a text channel.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (sub === "slowmode") {
      const seconds = interaction.options.getInteger("seconds", true);
      await targetChannel
        .setRateLimitPerUser(seconds, `Set by ${interaction.user.tag}`)
        .catch(() => null);
      await interaction.reply({
        content: `Slowmode set to **${seconds}s** in ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/mod slowmode used by <@${interaction.user.id}>`,
        fields: [
          { name: "Channel", value: `${targetChannel}`, inline: true },
          { name: "Seconds", value: `${seconds}`, inline: true }
        ]
      });
      return;
    }

    if (sub === "lock") {
      await targetChannel.permissionOverwrites
        .edit(interaction.guild.roles.everyone, { SendMessages: false })
        .catch(() => null);
      await interaction.reply({
        content: `Locked ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/mod lock used by <@${interaction.user.id}>`,
        fields: [{ name: "Channel", value: `${targetChannel}` }]
      });
      return;
    }

    if (sub === "unlock") {
      await targetChannel.permissionOverwrites
        .edit(interaction.guild.roles.everyone, { SendMessages: null })
        .catch(() => null);
      await interaction.reply({
        content: `Unlocked ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/mod unlock used by <@${interaction.user.id}>`,
        fields: [{ name: "Channel", value: `${targetChannel}` }]
      });
      return;
    }

    if (sub === "say") {
      const text = interaction.options.getString("message", true);
      const sayProblem = await describeChannelProblem(interaction, targetChannel, {
        checkMember: Boolean(interaction.options.getChannel("channel")),
        plainText: true
      });
      if (sayProblem) {
        await interaction.reply({ content: sayProblem, flags: MessageFlags.Ephemeral });
        return;
      }
      const sent = await targetChannel
        .send({
          content: text,
          allowedMentions: { parse: [] }
        })
        .catch(() => null);
      if (!sent) {
        await interaction.reply({
          content: "Failed to send message in the target channel.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      await interaction.reply({
        content: `Message sent in ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/mod say used by <@${interaction.user.id}>`,
        fields: [{ name: "Channel", value: `${targetChannel}` }]
      });
      return;
    }

    if (sub === "warnings") {
      const targetUser = interaction.options.getUser("user", true);
      const count = getMemberWarningCount(interaction.guildId, targetUser.id);
      const warnCases = casesForUser(targetUser.id)
        .filter((entry) => entry.type === "warn")
        .slice()
        .reverse();

      const lines = [
        `${targetUser} currently has **${count}** active warning${count === 1 ? "" : "s"}.`
      ];

      if (warnCases.length) {
        lines.push("", count === 0 ? "**Past Warnings (Cleared):**" : "**Warning History:**");
        let usedLength = lines.join("\n").length;
        let shown = 0;

        for (const entry of warnCases) {
          const modText = entry.moderatorId
            ? `<@${entry.moderatorId}>`
            : entry.moderatorName || "Unknown";
          const timeText = entry.createdAt
            ? ` (<t:${Math.floor(entry.createdAt / 1000)}:R>)`
            : "";
          const reasonText = truncateForEmbed(entry.reason || "No reason recorded", 250);
          const block = `**#${entry.number}** — Warned by ${modText}${timeText}\nReason: ${reasonText}`;
          if (usedLength + block.length + 1 > 3800) break;
          lines.push(block);
          usedLength += block.length + 1;
          shown += 1;
        }

        if (shown < warnCases.length) {
          lines.push(`...and ${warnCases.length - shown} older warning case(s).`);
        }
      } else if (count > 0) {
        lines.push("", "No warning case details recorded.");
      } else {
        lines.push("", "No warning history found.");
      }

      await interaction.reply({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "Warning Lookup",
            description: lines.join("\n"),
            color: COLORS.brand,
            thumbnail: targetUser.displayAvatarURL({ size: 256 })
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (sub === "clearwarnings") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const targetUser = interaction.options.getUser("user", true);
      setMemberWarningCount(interaction.guildId, targetUser.id, 0);
      saveBotState(botState);
      const roleStatus = await clearWarnStrikeRoles(
        interaction.guild,
        targetUser.id,
        interaction.user.tag
      );
      await interaction.editReply({
        content: `Cleared warnings for ${targetUser} (${roleStatus}).`
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/mod clearwarnings used by <@${interaction.user.id}>`,
        fields: [
          { name: "Target", value: `<@${targetUser.id}>`, inline: true },
          { name: "Strike Roles", value: roleStatus, inline: true }
        ]
      });
      return;
    }
  }
};
