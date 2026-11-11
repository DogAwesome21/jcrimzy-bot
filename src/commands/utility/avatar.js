"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("avatar")
  .setDescription("View a member's avatar or banner.")
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("Member to inspect (defaults to yourself)")
      .setRequired(false)
  )
  .addStringOption((option) =>
    option
      .setName("source")
      .setDescription("Which image to show")
      .setRequired(false)
      .addChoices(
        { name: "Global Avatar", value: "global" },
        { name: "Server Avatar", value: "server" },
        { name: "Banner", value: "banner" }
      )
  );

module.exports = {
  data,
  async execute(interaction) {
    const targetUser = interaction.options.getUser("user") || interaction.user;
    const source = interaction.options.getString("source") || "global";

    let imageUrl = null;
    let sourceLabel = "Global Avatar";

    if (source === "server") {
      if (!interaction.inGuild()) {
        await interaction.reply({
          content: "Server avatars can only be checked inside a server.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }
      const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
      imageUrl = member ? member.avatarURL({ size: 1024 }) : null;
      sourceLabel = "Server Avatar";
      if (!imageUrl) {
        imageUrl = targetUser.displayAvatarURL({ size: 1024 });
        sourceLabel = "Global Avatar (fallback)";
      }
    } else if (source === "banner") {
      const fullUser = await interaction.client.users
        .fetch(targetUser.id, { force: true })
        .catch(() => null);
      imageUrl = fullUser ? fullUser.bannerURL({ size: 1024 }) : null;
      sourceLabel = "Profile Banner";
      if (!imageUrl) {
        await interaction.reply({
          content: "That user does not have a visible banner.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }
    } else {
      imageUrl = targetUser.displayAvatarURL({ size: 1024 });
    }

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          title: `${targetUser.username} • ${sourceLabel}`,
          description: `[Open original image](${imageUrl})`,
          color: COLORS.brand,
          image: imageUrl,
          thumbnail: config.rulesThumbnailUrl
        })
      ]
    });
    return;
  }
};
