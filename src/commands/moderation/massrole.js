"use strict";

const { PermissionFlagsBits, SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { sendActionLog } = require("../../services/actionLog");
const { createCoolEmbed } = require("../../utils/embeds");
const { parseMessageLink } = require("../../utils/text");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("massrole")
  .setDescription("Give a role to every user mentioned in a target message.")
  .setDefaultMemberPermissions(null)
  .addStringOption((option) =>
    option
      .setName("messagelink")
      .setDescription("Discord message link containing user mentions")
      .setRequired(true)
  )
  .addRoleOption((option) =>
    option.setName("role").setDescription("Role to add to mentioned users").setRequired(true)
  );

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const messageLink = interaction.options.getString("messagelink", true);
    const role = interaction.options.getRole("role", true);
    const parsed = parseMessageLink(messageLink);

    if (!parsed || parsed.guildId !== interaction.guildId) {
      await interaction.reply({
        content: "Invalid message link. It must point to a message in this server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const targetChannel = await interaction.guild.channels
      .fetch(parsed.channelId)
      .catch(() => null);
    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.reply({
        content: "Could not access the channel from that message link.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const sourceMessage = await targetChannel.messages.fetch(parsed.messageId).catch(() => null);
    if (!sourceMessage) {
      await interaction.reply({
        content: "Could not find that message.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const botMember = interaction.guild.members.me || (await interaction.guild.members.fetchMe());
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({
        content: "I need the **Manage Roles** permission to run this command.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (role.managed || role.id === interaction.guild.roles.everyone.id) {
      await interaction.reply({
        content: "That role cannot be assigned manually.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (botMember.roles.highest.comparePositionTo(role) <= 0) {
      await interaction.reply({
        content: "That role is above (or equal to) my highest role. Move my role higher first.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const mentionedUserIds = [
      ...new Set(sourceMessage.mentions.users.filter((user) => !user.bot).map((user) => user.id))
    ];

    if (!mentionedUserIds.length) {
      await interaction.reply({
        content: "No user mentions were found in that message.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply();

    let added = 0;
    let alreadyHad = 0;
    let notFound = 0;
    let failed = 0;

    for (const userId of mentionedUserIds) {
      const member =
        interaction.guild.members.cache.get(userId) ||
        (await interaction.guild.members.fetch(userId).catch(() => null));

      if (!member) {
        notFound += 1;
        continue;
      }

      if (member.roles.cache.has(role.id)) {
        alreadyHad += 1;
        continue;
      }

      try {
        await member.roles.add(role.id, `Mass role by ${interaction.user.tag} from ${messageLink}`);
        added += 1;
      } catch {
        failed += 1;
      }
    }

    await interaction.editReply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "Mass Role Complete",
          color: COLORS.brand,
          fields: [
            { name: "Role", value: `<@&${role.id}>`, inline: true },
            { name: "Mentioned Users", value: `${mentionedUserIds.length}`, inline: true },
            { name: "Added", value: `${added}`, inline: true },
            { name: "Already Had Role", value: `${alreadyHad}`, inline: true },
            { name: "Not Found", value: `${notFound}`, inline: true },
            { name: "Failed", value: `${failed}`, inline: true },
            { name: "Source Message", value: `[Jump to message](${messageLink})`, inline: false }
          ],
          thumbnail: config.rulesThumbnailUrl
        })
      ]
    });

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/massrole used by <@${interaction.user.id}>`,
      fields: [
        { name: "Role", value: `<@&${role.id}>`, inline: true },
        { name: "Added", value: `${added}`, inline: true },
        { name: "Message", value: `[Jump](${messageLink})`, inline: true }
      ]
    });
    return;
  }
};
