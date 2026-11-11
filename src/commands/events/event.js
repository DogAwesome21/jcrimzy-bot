"use strict";

const { ChannelType, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { createEventInfoEmbed, getGuildEventData } = require("../../features/events/events");
const { sendActionLog } = require("../../services/actionLog");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { parseDurationInput } = require("../../utils/time");
const {
  POSTABLE_TYPES,
  addPostChannelOption,
  describeChannelProblem
} = require("../../utils/targetChannel");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("event")
  .setDescription("Jcrimzy Events scheduling and announcements.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("set")
      .setDescription("Set/update the next upcoming event.")
      .addStringOption((option) =>
        option.setName("title").setDescription("Event title").setRequired(true).setMaxLength(120)
      )
      .addStringOption((option) =>
        option
          .setName("starts-in")
          .setDescription("When it starts from now (example: 2h, 1d4h)")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("description")
          .setDescription("Event details/format")
          .setRequired(false)
          .setMaxLength(1000)
      )
      .addStringOption((option) =>
        option
          .setName("duration")
          .setDescription("Optional event length (example: 1h30m)")
          .setRequired(false)
      )
      .addUserOption((option) =>
        option.setName("host").setDescription("Host user").setRequired(false)
      )
      .addRoleOption((option) =>
        option
          .setName("event-role")
          .setDescription("Role to ping on event updates")
          .setRequired(false)
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Announcement channel (defaults to #general)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
  )
  .addSubcommand((sub) => sub.setName("clear").setDescription("Clear the current upcoming event."))
  .addSubcommand((sub) =>
    addPostChannelOption(
      sub.setName("ping").setDescription("Post an event ping for the upcoming event."),
      "Channel to post the ping in (defaults to the event's announcement channel)"
    )
  )
  .addSubcommand((sub) =>
    sub
      .setName("winner")
      .setDescription("Announce an event winner and archive result.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Winning member").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("event-name")
          .setDescription("Event name (defaults to upcoming event title)")
          .setRequired(false)
          .setMaxLength(120)
      )
      .addStringOption((option) =>
        option.setName("prize").setDescription("Prize won").setRequired(false).setMaxLength(200)
      )
      .addStringOption((option) =>
        option
          .setName("notes")
          .setDescription("Optional winner notes")
          .setRequired(false)
          .setMaxLength(500)
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel to announce in (defaults to the event's announcement channel)")
          .addChannelTypes(...POSTABLE_TYPES)
          .setRequired(false)
      )
  );

module.exports = {
  data,
  access: "staff",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const guildEvents = getGuildEventData(interaction.guildId);

    if (sub === "set") {
      const title = interaction.options.getString("title", true);
      const startsInRaw = interaction.options.getString("starts-in", true);
      const description = interaction.options.getString("description") || "";
      const durationRaw = interaction.options.getString("duration");
      const host = interaction.options.getUser("host") || interaction.user;
      const pingRole = interaction.options.getRole("event-role");
      const selectedChannel = interaction.options.getChannel("channel");
      const startsInMs = parseDurationInput(startsInRaw);
      const durationMs = durationRaw ? parseDurationInput(durationRaw) : null;

      if (!startsInMs || startsInMs < 10000) {
        await interaction.reply({
          content: "Invalid `starts-in` value. Example formats: `45m`, `2h`, `1d4h`.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (durationRaw && (!durationMs || durationMs < 60000)) {
        await interaction.reply({
          content: "Invalid duration. Use formats like `1h30m` (minimum 1 minute).",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const configuredGeneral = await interaction.guild.channels
        .fetch(config.generalChannelId)
        .catch(() => null);
      const announceChannel = selectedChannel || configuredGeneral || interaction.channel;
      const announceProblem = await describeChannelProblem(interaction, announceChannel, {
        checkMember: Boolean(selectedChannel)
      });
      if (announceProblem) {
        await interaction.reply({ content: announceProblem, flags: MessageFlags.Ephemeral });
        return;
      }
      const startAt = Date.now() + startsInMs;
      const endAt = durationMs ? startAt + durationMs : null;

      guildEvents.upcoming = {
        title,
        description,
        hostId: host.id,
        roleId: pingRole ? pingRole.id : null,
        channelId:
          announceChannel && announceChannel.isTextBased()
            ? announceChannel.id
            : interaction.channelId,
        startAt,
        endAt,
        createdBy: interaction.user.id,
        createdAt: Date.now()
      };
      saveBotState(botState);

      if (announceChannel && announceChannel.isTextBased()) {
        await announceChannel
          .send(
            withBrandAssets({
              content: pingRole ? `<@&${pingRole.id}>` : null,
              embeds: [
                createCoolEmbed({
                  user: interaction.user,
                  title: "📅 New Event Scheduled",
                  description: description || "Event details coming soon.",
                  color: COLORS.brand,
                  thumbnail: config.rulesThumbnailUrl,
                  fields: [
                    { name: "Event", value: title, inline: false },
                    { name: "Starts", value: `<t:${Math.floor(startAt / 1000)}:F>`, inline: true },
                    { name: "Host", value: `<@${host.id}>`, inline: true }
                  ]
                })
              ],
              allowedMentions: pingRole ? { roles: [pingRole.id] } : { parse: [] }
            })
          )
          .catch(() => null);
      }

      await interaction.reply({
        embeds: [createEventInfoEmbed(interaction.guildId)],
        flags: MessageFlags.Ephemeral
      });

      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/event set used by <@${interaction.user.id}>`,
        fields: [{ name: "Event", value: title }]
      });
      return;
    }

    if (sub === "clear") {
      if (!guildEvents.upcoming) {
        await interaction.reply({
          content: "No upcoming event is set right now.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      guildEvents.history.push({
        title: guildEvents.upcoming.title,
        winnerId: null,
        prize: null,
        notes: "Cleared by staff.",
        endedAt: Date.now()
      });
      guildEvents.history = guildEvents.history.slice(-30);
      guildEvents.upcoming = null;
      saveBotState(botState);

      await interaction.reply({
        content: "Upcoming event cleared.",
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/event clear used by <@${interaction.user.id}>`
      });
      return;
    }

    if (sub === "ping") {
      if (!guildEvents.upcoming) {
        await interaction.reply({
          content: "No upcoming event is set right now.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const pickedPingChannel = interaction.options.getChannel("channel");
      const pingChannel =
        pickedPingChannel ||
        (await interaction.guild.channels.fetch(guildEvents.upcoming.channelId).catch(() => null));
      const targetChannel =
        pingChannel && pingChannel.isTextBased() ? pingChannel : interaction.channel;
      const pingProblem = await describeChannelProblem(interaction, targetChannel, {
        checkMember: Boolean(pickedPingChannel)
      });
      if (pingProblem) {
        await interaction.reply({ content: pingProblem, flags: MessageFlags.Ephemeral });
        return;
      }
      const roleId = guildEvents.upcoming.roleId;

      await targetChannel.send(
        withBrandAssets({
          content: roleId ? `<@&${roleId}>` : "🔔 Event reminder!",
          embeds: [
            createCoolEmbed({
              user: interaction.user,
              title: "🔔 Event Reminder",
              description: guildEvents.upcoming.description || "Get ready for the next event.",
              color: COLORS.brand,
              thumbnail: config.rulesThumbnailUrl,
              fields: [
                { name: "Event", value: guildEvents.upcoming.title, inline: false },
                {
                  name: "Starts",
                  value: `<t:${Math.floor(guildEvents.upcoming.startAt / 1000)}:F>`,
                  inline: true
                },
                { name: "Host", value: `<@${guildEvents.upcoming.hostId}>`, inline: true }
              ]
            })
          ],
          allowedMentions: roleId ? { roles: [roleId] } : { parse: [] }
        })
      );

      await interaction.reply({ content: "Event ping sent.", flags: MessageFlags.Ephemeral });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/event ping used by <@${interaction.user.id}>`
      });
      return;
    }

    if (sub === "winner") {
      const winner = interaction.options.getUser("user", true);
      const prize = interaction.options.getString("prize");
      const notes = interaction.options.getString("notes");
      const explicitEventName = interaction.options.getString("event-name");
      const eventName =
        explicitEventName || (guildEvents.upcoming ? guildEvents.upcoming.title : "Jcrimzy Event");

      const winnerEmbed = createCoolEmbed({
        user: interaction.user,
        title: "🏆 Event Winner",
        description: `${winner} won **${eventName}**!`,
        color: COLORS.brand,
        thumbnail: winner.displayAvatarURL({ size: 256 }),
        fields: [
          { name: "Winner", value: `${winner}`, inline: true },
          { name: "Event", value: eventName, inline: true },
          { name: "Prize", value: prize || "Not specified", inline: true }
        ]
      });
      if (notes) {
        winnerEmbed.addFields({ name: "Notes", value: notes });
      }

      const pickedWinnerChannel = interaction.options.getChannel("channel");
      const announceChannelId = guildEvents.upcoming
        ? guildEvents.upcoming.channelId
        : interaction.channelId;
      const announceChannel =
        pickedWinnerChannel ||
        (await interaction.guild.channels.fetch(announceChannelId).catch(() => null));
      const targetChannel =
        announceChannel && announceChannel.isTextBased() ? announceChannel : interaction.channel;
      const winnerProblem = await describeChannelProblem(interaction, targetChannel, {
        checkMember: Boolean(pickedWinnerChannel)
      });
      if (winnerProblem) {
        await interaction.reply({ content: winnerProblem, flags: MessageFlags.Ephemeral });
        return;
      }
      await targetChannel.send(withBrandAssets({ content: `${winner}`, embeds: [winnerEmbed] }));

      guildEvents.history.push({
        title: eventName,
        winnerId: winner.id,
        prize: prize || null,
        notes: notes || null,
        endedAt: Date.now()
      });
      guildEvents.history = guildEvents.history.slice(-30);

      if (
        guildEvents.upcoming &&
        (!explicitEventName || explicitEventName === guildEvents.upcoming.title)
      ) {
        guildEvents.upcoming = null;
      }
      saveBotState(botState);

      await interaction.reply({
        content: "Winner announced and saved.",
        flags: MessageFlags.Ephemeral
      });
      await sendActionLog({
        executor: interaction.user,
        type: "moderation",
        guild: interaction.guild,
        title: "Moderator Command",
        description: `/event winner used by <@${interaction.user.id}>`,
        fields: [{ name: "Winner", value: `<@${winner.id}>` }]
      });
      return;
    }
  }
};
