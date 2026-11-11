"use strict";

const { MessageFlags } = require("discord.js");
const {
  endGiveaway,
  getGiveawayEntries,
  updateGiveawayMessage
} = require("../../features/giveaways/giveaways");
const { getInviteCount } = require("../../features/invites/invites");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  id: "giveaway:",
  matches: (interaction) => interaction.isButton() && interaction.customId.startsWith("giveaway:"),
  async execute(interaction) {
    const [, action, giveawayId] = interaction.customId.split(":");
    const giveaway = botState.giveaways[giveawayId];

    if (!giveaway || giveaway.guildId !== interaction.guildId) {
      await interaction.reply({
        content: "This giveaway is no longer available.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (action === "participants") {
      if (giveaway.entriesPruned) {
        await interaction.reply({
          content: `The entrant list of this old giveaway was cleaned up. It had **${giveaway.entryCount || 0}** participants.`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }
      const entries = getGiveawayEntries(giveaway);
      await interaction.reply({
        embeds: [
          createCoolEmbed({
            title: "Giveaway Participants",
            description: entries.length
              ? entries
                  .slice(0, 50)
                  .map((id, idx) => `${idx + 1}. <@${id}>`)
                  .join("\n")
              : "No participants yet.",
            color: COLORS.brand
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (action === "enter") {
      if (giveaway.ended || Date.now() >= giveaway.endsAt) {
        const guild = interaction.guild;
        if (guild && !giveaway.ended) await endGiveaway(guild, giveaway.id);
        await interaction.reply({
          content: "This giveaway already ended.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const alreadyEntered = Boolean(giveaway.entries[interaction.user.id]);

      if (!alreadyEntered && giveaway.minInvites > 0) {
        const inviteCount = getInviteCount(interaction.guildId, interaction.user.id);
        if (inviteCount < giveaway.minInvites) {
          await interaction.editReply({
            embeds: [
              createCoolEmbed({
                title: "Not Enough Invites",
                description: `You need **${giveaway.minInvites}** or more invites to join this giveaway.\nYou currently have **${inviteCount}**.`,
                color: COLORS.danger
              })
            ]
          });
          return;
        }
      }

      if (!alreadyEntered) {
        giveaway.entries[interaction.user.id] = true;
        saveBotState(botState);
        await updateGiveawayMessage(interaction.guild, giveaway);
      }

      await interaction.editReply({
        embeds: [
          createCoolEmbed({
            title: alreadyEntered ? "Already Entered" : "Giveaway Entered",
            description: alreadyEntered
              ? `You're already in the giveaway for **${giveaway.prize}**.`
              : `You have successfully entered the giveaway for **${giveaway.prize}**!`,
            color: alreadyEntered ? COLORS.info : COLORS.success
          })
        ]
      });
      return;
    }
  }
};
