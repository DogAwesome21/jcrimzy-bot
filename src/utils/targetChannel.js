"use strict";

const { ChannelType, PermissionFlagsBits, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../brand-assets");

const POSTABLE_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const BOT_REQUIRED = [
  ["ViewChannel", PermissionFlagsBits.ViewChannel],
  ["SendMessages", PermissionFlagsBits.SendMessages],
  ["EmbedLinks", PermissionFlagsBits.EmbedLinks],
  ["AttachFiles", PermissionFlagsBits.AttachFiles]
];

const MEMBER_REQUIRED = [
  ["ViewChannel", PermissionFlagsBits.ViewChannel],
  ["SendMessages", PermissionFlagsBits.SendMessages]
];

const addPostChannelOption = (builder, description = "Channel to post in") =>
  builder.addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription(description)
      .addChannelTypes(...POSTABLE_TYPES)
      .setRequired(false)
  );

const missingFrom = (permissions, required) =>
  permissions
    ? required.filter(([, flag]) => !permissions.has(flag)).map(([name]) => name)
    : required.map(([n]) => n);

const describeChannelProblem = async (
  interaction,
  channel,
  { checkMember = true, plainText = false } = {}
) => {
  if (
    !channel ||
    typeof channel.isTextBased !== "function" ||
    !channel.isTextBased() ||
    !channel.guild
  ) {
    return "That is not a text channel I can post in.";
  }

  const me = channel.guild.members.me || (await channel.guild.members.fetchMe().catch(() => null));
  const botMissing = missingFrom(
    me && channel.permissionsFor(me),
    plainText ? MEMBER_REQUIRED : BOT_REQUIRED
  );
  if (botMissing.length) {
    return `I can't post in ${channel}. I am missing: ${botMissing.join(", ")}.`;
  }

  if (checkMember) {
    const member =
      interaction.member && interaction.member.permissions
        ? interaction.member
        : await channel.guild.members.fetch(interaction.user.id).catch(() => null);
    const memberMissing = missingFrom(member && channel.permissionsFor(member), MEMBER_REQUIRED);
    if (memberMissing.length) {
      return `You can't make me post in ${channel} because you can't send messages there yourself.`;
    }
  }
  return null;
};

const resolvePostChannel = async (interaction, { fallback = "current", notFoundMessage } = {}) => {
  const picked = interaction.options.getChannel("channel");
  let channel = picked;

  if (!channel) {
    channel =
      fallback === "current"
        ? interaction.channel
        : await interaction.guild.channels.fetch(fallback).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      await interaction.reply({
        content: notFoundMessage || "I could not find the channel to post in.",
        flags: MessageFlags.Ephemeral
      });
      return null;
    }
  }

  const problem = await describeChannelProblem(interaction, channel, {
    checkMember: Boolean(picked)
  });
  if (problem) {
    await interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });
    return null;
  }
  return channel;
};

const postAndConfirm = async (interaction, channel, payload, confirmation) => {
  let message;
  try {
    message = await channel.send(withBrandAssets(payload));
  } catch (error) {
    console.error(`Failed to post in channel ${channel.id}:`, error);
    await interaction.reply({
      content: `Discord refused the post in ${channel}: ${error.message}`,
      flags: MessageFlags.Ephemeral
    });
    return null;
  }
  const jump = message.url ? ` [Jump to message](${message.url})` : "";
  await interaction.reply({ content: `${confirmation}${jump}`, flags: MessageFlags.Ephemeral });
  return message;
};

module.exports = {
  POSTABLE_TYPES,
  addPostChannelOption,
  describeChannelProblem,
  resolvePostChannel,
  postAndConfirm
};
