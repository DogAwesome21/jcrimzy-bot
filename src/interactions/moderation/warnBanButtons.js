"use strict";

const {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");
const config = require("../../config/index");
const { checkBanTargetEligibility } = require("../../features/moderation/warnings");
const { memberHasRole } = require("../../utils/discord");

module.exports = {
  id: "warnban:",
  matches: (interaction) => interaction.isButton() && interaction.customId.startsWith("warnban:"),
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    const [, action, moderatorId, targetUserId] = interaction.customId.split(":");
    if (!["open", "dismiss"].includes(action) || !moderatorId || !targetUserId) {
      await interaction.reply({
        content: "Invalid ban prompt action.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.user.id !== moderatorId) {
      await interaction.reply({
        content: "Only the moderator who ran `/warn` can use this prompt.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!memberHasRole(interaction, config.staffRoleId)) {
      await interaction.reply({
        content: "You need the staff team role to use this prompt.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (action === "dismiss") {
      await interaction.update({
        content: `No ban issued for <@${targetUserId}>. Warning remains recorded.`,
        embeds: [],
        components: []
      });
      return;
    }

    const moderatorMember =
      interaction.member && interaction.member.roles
        ? interaction.member
        : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    const problem = moderatorMember
      ? await checkBanTargetEligibility(interaction.guild, moderatorMember, targetUserId)
      : "Could not verify your permissions in this server.";

    if (problem) {
      await interaction.reply({
        content: problem,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const modal = new ModalBuilder()
      .setCustomId(`warnbanmodal:${moderatorId}:${targetUserId}`)
      .setTitle("Ban Member (3rd Strike)");

    const reasonInput = new TextInputBuilder()
      .setCustomId("warnban:reason")
      .setLabel("Reason for ban")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(512)
      .setPlaceholder("Enter the reason for banning this member.");

    modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
    await interaction.showModal(modal);
  }
};
