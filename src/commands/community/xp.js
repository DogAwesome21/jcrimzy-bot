"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getLevelFromXp, getXpData, levelToXp } = require("../../features/xp/xp");
const { sendActionLog } = require("../../services/actionLog");
const { botState, getGuildBucket, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("xp")
  .setDescription("XP administration commands.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("add")
      .setDescription("Add XP to a member.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("XP amount").setRequired(true).setMinValue(1)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("remove")
      .setDescription("Remove XP from a member.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("XP amount").setRequired(true).setMinValue(1)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("reset-member")
      .setDescription("Reset XP for one member.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
  )
  .addSubcommand((sub) => sub.setName("reset-server").setDescription("Reset XP for the server."))
  .addSubcommand((sub) =>
    sub
      .setName("set-level")
      .setDescription("Set a member's level.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("level").setDescription("New level").setRequired(true).setMinValue(0)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-xp")
      .setDescription("Set a member's total XP.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target member").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("xp").setDescription("Total XP").setRequired(true).setMinValue(0)
      )
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildXp = getGuildBucket(botState.xp, interaction.guildId);

    if (sub === "reset-server") {
      botState.xp[interaction.guildId] = {};
      saveBotState(botState);
      await interaction.reply({
        content: "Server XP has been reset.",
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/xp reset-server used by <@${interaction.user.id}>`
      });
      return;
    }

    const targetUser = interaction.options.getUser("user", true);
    const data = getXpData(interaction.guildId, targetUser.id);

    if (sub === "add") {
      const amount = interaction.options.getInteger("amount", true);
      data.xp += amount;
    } else if (sub === "remove") {
      const amount = interaction.options.getInteger("amount", true);
      data.xp = Math.max(0, data.xp - amount);
    } else if (sub === "reset-member") {
      guildXp[targetUser.id] = { xp: 0, lastMessageAt: 0 };
    } else if (sub === "set-level") {
      const level = interaction.options.getInteger("level", true);
      data.xp = levelToXp(level);
    } else if (sub === "set-xp") {
      const xp = interaction.options.getInteger("xp", true);
      data.xp = Math.max(0, xp);
    }

    saveBotState(botState);
    const fresh = getXpData(interaction.guildId, targetUser.id);

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "XP Updated",
          color: COLORS.brand,
          description: `${targetUser} now has **${fresh.xp} XP** (Level **${getLevelFromXp(
            fresh.xp
          )}**).`,
          thumbnail: targetUser.displayAvatarURL({ size: 256 })
        })
      ],
      flags: MessageFlags.Ephemeral
    });

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/xp ${sub} used by <@${interaction.user.id}>`,
      fields: [{ name: "Target", value: `<@${targetUser.id}>` }]
    });
    return;
  }
};
