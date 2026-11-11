"use strict";

const { ChannelType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { stickyMessages } = require("../../features/sticky/stickyMessages");
const { sendActionLog } = require("../../services/actionLog");
const { memberHasRole } = require("../../utils/discord");
const { describeChannelProblem } = require("../../utils/targetChannel");

const data = new SlashCommandBuilder()
  .setName("stick")
  .setDescription("Send and pin a sticky message in a target channel.")
  .setDefaultMemberPermissions(null)
  .addStringOption((option) =>
    option.setName("message").setDescription("Message to stick").setRequired(true)
  )
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Channel to post the sticky message in")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)
  );

module.exports = {
  data,
  async execute(interaction) {
    if (!memberHasRole(interaction, config.managerRoleId)) {
      await interaction.reply({
        content: "You need the management team role to use this command.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const targetChannel = interaction.options.getChannel("channel");
    const messageText = interaction.options.getString("message", true);
    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        content: "That channel is not a text channel.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const stickProblem = await describeChannelProblem(interaction, targetChannel, {
      plainText: true
    });
    if (stickProblem) {
      await interaction.reply({ content: stickProblem, flags: MessageFlags.Ephemeral });
      return;
    }

    try {
      const existingSticky = stickyMessages.get(targetChannel.id);
      if (existingSticky) {
        const oldMessage = await targetChannel.messages
          .fetch(existingSticky.messageId)
          .catch(() => null);
        if (oldMessage) {
          await oldMessage.delete().catch(() => {});
        }
      }

      const sent = await targetChannel.send({ content: messageText });
      stickyMessages.set(targetChannel.id, {
        messageId: sent.id,
        content: messageText
      });

      await interaction.reply({
        content: `Sticky message sent in ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/stick used by <@${interaction.user.id}>`,
        fields: [
          { name: "Channel", value: `${targetChannel}` },
          { name: "Message ID", value: sent.id }
        ]
      });
    } catch (error) {
      console.error("Stick failed:", error);
      await interaction.reply({
        content: "Failed to send/pin that sticky message.",
        flags: MessageFlags.Ephemeral
      });
    }
    return;
  }
};
