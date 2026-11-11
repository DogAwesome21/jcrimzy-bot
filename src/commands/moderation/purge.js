"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { sendActionLog } = require("../../services/actionLog");

const data = new SlashCommandBuilder()
  .setName("purge")
  .setDescription("Bulk delete messages in this channel.")
  .setDefaultMemberPermissions(null)
  .addIntegerOption((option) =>
    option
      .setName("amount")
      .setDescription("Number of messages to delete (1-100)")
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(100)
  );

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    const amount = interaction.options.getInteger("amount", true);
    if (!interaction.channel || !interaction.channel.isTextBased()) {
      await interaction.reply({
        content: "This channel cannot be purged.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const deleted = await interaction.channel.bulkDelete(amount, true).catch(() => null);
    const deletedCount = deleted ? deleted.size : 0;
    await interaction.reply({
      content: `Deleted ${deletedCount} messages.`,
      flags: MessageFlags.Ephemeral
    });

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/purge used by <@${interaction.user.id}>`,
      fields: [
        { name: "Channel", value: `${interaction.channel}` },
        { name: "Deleted", value: `${deletedCount}` }
      ]
    });
    return;
  }
};
