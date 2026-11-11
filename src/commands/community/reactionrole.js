"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const {
  getReactionRoleStore,
  forgetReactionRoleMessage,
  rememberReactionRoleChannel
} = require("../../features/reactionRoles/reactionRoles");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { normalizeEmojiInput, parseMessageLink } = require("../../utils/text");

const data = new SlashCommandBuilder()
  .setName("reactionrole")
  .setDescription("Reaction role management.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("add")
      .setDescription("Attach a role to a reaction on a message.")
      .addStringOption((option) =>
        option.setName("emoji").setDescription("Emoji (unicode or custom)").setRequired(true)
      )
      .addRoleOption((option) =>
        option.setName("role").setDescription("Role to assign").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("type")
          .setDescription("Reaction role behavior")
          .setRequired(true)
          .addChoices(
            { name: "toggle (default)", value: "toggle" },
            { name: "add on react, remove on unreact", value: "add" },
            { name: "remove on react, add on unreact", value: "remove" }
          )
      )
      .addStringOption((option) =>
        option.setName("message-link").setDescription("Discord message link").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("remove")
      .setDescription("Remove a reaction role binding from a message.")
      .addStringOption((option) =>
        option.setName("emoji").setDescription("Emoji (unicode or custom)").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("message-link").setDescription("Discord message link").setRequired(true)
      )
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const emojiInput = interaction.options.getString("emoji", true);
    const messageLink = interaction.options.getString("message-link", true);
    const parsed = parseMessageLink(messageLink);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!parsed || parsed.guildId !== interaction.guildId) {
      await interaction.editReply({
        content: "Invalid message link. It must point to this server."
      });
      return;
    }

    const targetChannel = await interaction.guild.channels
      .fetch(parsed.channelId)
      .catch(() => null);
    if (!targetChannel || !targetChannel.isTextBased()) {
      await interaction.editReply({
        content: "Could not find the target channel/message."
      });
      return;
    }

    const targetMessage = await targetChannel.messages.fetch(parsed.messageId).catch(() => null);
    if (!targetMessage) {
      await interaction.editReply({
        content: "Could not find the target message."
      });
      return;
    }

    const normalized = normalizeEmojiInput(emojiInput);
    const guildStore = getReactionRoleStore(interaction.guildId);

    if (sub === "add") {
      const role = interaction.options.getRole("role", true);
      const type = interaction.options.getString("type", true);
      await targetMessage.react(normalized.reactValue).catch(() => null);

      if (!guildStore[targetMessage.id]) guildStore[targetMessage.id] = {};
      guildStore[targetMessage.id][normalized.key] = {
        roleId: role.id,
        type
      };
      rememberReactionRoleChannel(targetMessage.id, targetMessage.channelId);
      saveBotState(botState);

      await interaction.editReply({
        content: `Reaction role added on [message](${messageLink}).`
      });

      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/reactionrole add used by <@${interaction.user.id}>`,
        fields: [
          { name: "Role", value: `<@&${role.id}>`, inline: true },
          { name: "Type", value: type, inline: true },
          { name: "Message", value: `[Jump](${messageLink})` }
        ]
      });
      return;
    }

    if (sub === "remove") {
      const messageStore = guildStore[targetMessage.id];
      if (!messageStore || !messageStore[normalized.key]) {
        await interaction.editReply({
          content: "No reaction role binding found for that emoji/message."
        });
        return;
      }

      delete messageStore[normalized.key];
      if (!Object.keys(messageStore).length) {
        forgetReactionRoleMessage(interaction.guildId, targetMessage.id);
      }
      saveBotState(botState);

      await interaction.editReply({
        content: `Reaction role removed from [message](${messageLink}).`
      });

      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/reactionrole remove used by <@${interaction.user.id}>`,
        fields: [{ name: "Message", value: `[Jump](${messageLink})` }]
      });
      return;
    }

    await interaction.editReply({ content: "Unsupported subcommand." });
    return;
  }
};
