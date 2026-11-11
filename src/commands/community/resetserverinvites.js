"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { fetchGuildInvitesToCache, inviteCache } = require("../../features/invites/invites");
const { sendActionLog } = require("../../services/actionLog");
const { botState, getGuildBucket, saveBotState } = require("../../services/storage");

const data = new SlashCommandBuilder()
  .setName("resetserverinvites")
  .setDescription("Reset all tracked invite counts for this server.")
  .setDefaultMemberPermissions(null);

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Use this in a server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const previousEntryCount = Object.keys(
      getGuildBucket(botState.invites, interaction.guildId)
    ).length;

    botState.invites[interaction.guildId] = {};
    saveBotState(botState);
    inviteCache.delete(interaction.guildId);
    await fetchGuildInvitesToCache(interaction.guild);

    await interaction.reply({
      content: `Invite tracking has been reset for this server. Cleared **${previousEntryCount}** tracked member${previousEntryCount === 1 ? "" : "s"}.`,
      flags: MessageFlags.Ephemeral
    });

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/resetserverinvites used by <@${interaction.user.id}>`,
      fields: [{ name: "Members Cleared", value: `${previousEntryCount}` }]
    });
    return;
  }
};
