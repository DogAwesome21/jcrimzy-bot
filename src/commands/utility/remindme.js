"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { parseDurationInput } = require("../../utils/time");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("remindme")
  .setDescription("Create a personal reminder.")
  .addStringOption((option) =>
    option
      .setName("in")
      .setDescription("When to remind you (example: 45m, 2h, 1d12h)")
      .setRequired(true)
  )
  .addStringOption((option) =>
    option.setName("message").setDescription("Reminder text").setRequired(true).setMaxLength(800)
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server so I can remind you in-channel.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const input = interaction.options.getString("in", true);
    const reminderText = interaction.options.getString("message", true);
    const durationMs = parseDurationInput(input);

    if (!durationMs || durationMs < 15000) {
      await interaction.reply({
        content: "Invalid time. Use formats like `30m`, `2h`, `1d12h` (minimum 15s).",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const maxDuration = 60 * 24 * 60 * 60 * 1000;
    if (durationMs > maxDuration) {
      await interaction.reply({
        content: "Reminder duration is too long. Max supported duration is 60 days.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!Array.isArray(botState.reminders)) botState.reminders = [];
    const reminder = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      userId: interaction.user.id,
      message: reminderText,
      createdAt: Date.now(),
      remindAt: Date.now() + durationMs,
      sent: false
    };

    botState.reminders.push(reminder);
    saveBotState(botState);

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: "Reminder Set",
          description: `I will remind you <t:${Math.floor(reminder.remindAt / 1000)}:R>.`,
          color: COLORS.brand,
          fields: [{ name: "Reminder", value: reminderText }]
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return;
  }
};
