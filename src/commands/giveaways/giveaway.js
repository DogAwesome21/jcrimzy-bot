"use strict";

const { ChannelType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const {
  createGiveawayComponents,
  createGiveawayEmbed,
  rerollGiveaway,
  updateGiveawayMessage
} = require("../../features/giveaways/giveaways");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { parseDurationInput } = require("../../utils/time");
const { describeChannelProblem } = require("../../utils/targetChannel");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("giveaway")
  .setDescription("Giveaway management commands.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("create")
      .setDescription("Create a giveaway.")
      .addStringOption((option) =>
        option.setName("prize").setDescription("Giveaway prize").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("duration").setDescription("Duration, e.g. 30m, 2h, 1d12h").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("winners")
          .setDescription("Number of winners")
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(20)
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel where giveaway is posted")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("minimum-invites")
          .setDescription("Minimum invites required to join (optional)")
          .setRequired(false)
          .setMinValue(0)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("reroll")
      .setDescription("Reroll a giveaway winner")
      .addStringOption((option) =>
        option.setName("giveaway_id").setDescription("The giveaway ID").setRequired(true)
      )
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === "reroll") {
      const giveawayId = interaction.options.getString("giveaway_id", true);
      const giveaway = botState.giveaways[giveawayId];

      if (!giveaway) {
        await interaction.reply({
          content: "❌ Giveaway not found.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (giveaway.guildId !== interaction.guildId) {
        await interaction.reply({
          content: "❌ That giveaway does not belong to this server.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const result = await rerollGiveaway(interaction.guild, giveawayId);

      if (!result.success) {
        await interaction.reply({ content: result.message, flags: MessageFlags.Ephemeral });
        return;
      }

      const winnersMentions = result.winnerIds.map((id) => `<@${id}>`).join(", ");

      await interaction.reply({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "Giveaway Rerolled",
            description: `Giveaway: **${giveaway.prize}**\n\nNew winner${result.winnerIds.length > 1 ? "s" : ""}: ${winnersMentions}`,
            color: COLORS.brand
          })
        ],
        flags: MessageFlags.Ephemeral
      });

      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/giveaway reroll used by <@${interaction.user.id}>`,
        fields: [
          { name: "Prize", value: giveaway.prize, inline: false },
          { name: "New Winner(s)", value: winnersMentions, inline: false },
          { name: "Giveaway ID", value: giveawayId, inline: false }
        ]
      });
      return;
    }

    if (sub !== "create") {
      await interaction.reply({
        content: "Unsupported subcommand.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const prize = interaction.options.getString("prize", true);
    const durationInput = interaction.options.getString("duration", true);
    const winners = interaction.options.getInteger("winners", true);
    const targetChannel = interaction.options.getChannel("channel", true);
    const minInvites = interaction.options.getInteger("minimum-invites") || 0;
    const durationMs = parseDurationInput(durationInput);

    if (!durationMs || durationMs < 10000) {
      await interaction.reply({
        content: "Invalid duration. Use formats like `30m`, `2h`, `1d12h`.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!targetChannel.isTextBased()) {
      await interaction.reply({
        content: "Target channel must be a text channel.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const giveawayProblem = await describeChannelProblem(interaction, targetChannel);
    if (giveawayProblem) {
      await interaction.reply({ content: giveawayProblem, flags: MessageFlags.Ephemeral });
      return;
    }

    const giveawayId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const endsAt = Date.now() + durationMs;
    const giveaway = {
      id: giveawayId,
      guildId: interaction.guildId,
      channelId: targetChannel.id,
      messageId: null,
      hostId: interaction.user.id,
      prize,
      winners,
      endsAt,
      minInvites,
      entries: {},
      ended: false,
      endedAt: null,
      winnerIds: []
    };

    const sent = await targetChannel.send(
      withBrandAssets({
        embeds: [createGiveawayEmbed(giveaway)],
        components: createGiveawayComponents(giveaway)
      })
    );

    giveaway.messageId = sent.id;
    botState.giveaways[giveawayId] = giveaway;
    saveBotState(botState);

    await updateGiveawayMessage(interaction.guild, giveaway);

    await interaction.reply({
      embeds: [
        createCoolEmbed({
          user: interaction.user,
          title: "Giveaway Created",
          description: `Created in ${targetChannel}\nPrize: **${prize}**\nEnds: <t:${Math.floor(
            endsAt / 1000
          )}:R>`,
          color: COLORS.brand
        })
      ],
      flags: MessageFlags.Ephemeral
    });

    await sendActionLog({
      executor: interaction.user,
      type: "moderation",
      guild: interaction.guild,
      title: "Moderator Command",
      description: `/giveaway create used by <@${interaction.user.id}>`,
      fields: [
        { name: "Prize", value: prize, inline: false },
        { name: "Winners", value: `${winners}`, inline: true },
        { name: "Channel", value: `${targetChannel}`, inline: true },
        ...(minInvites > 0
          ? [{ name: "Minimum Invites", value: `${minInvites}`, inline: true }]
          : [])
      ]
    });
    return;
  }
};
