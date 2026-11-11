"use strict";

const { SlashCommandBuilder } = require("discord.js");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("pfp")
  .setDescription("Show a user's profile picture in a blue embed.")
  .setDefaultMemberPermissions(null)
  .addUserOption((option) =>
    option
      .setName("user")
      .setDescription("The user whose profile picture you want to see")
      .setRequired(false)
  );

module.exports = {
  data,
  async execute(interaction) {
    const targetUser = interaction.options.getUser("user") || interaction.user;
    const avatarUrl = targetUser.displayAvatarURL({ size: 1024 });
    const embed = createCoolEmbed({
      title: `${targetUser.username}'s Profile Picture`,
      description: `Requested by **${interaction.user.username}**`,
      image: avatarUrl,
      fields: [{ name: "User ID", value: targetUser.id }],
      color: COLORS.info
    });
    await interaction.reply({ embeds: [embed] });
    return;
  }
};
