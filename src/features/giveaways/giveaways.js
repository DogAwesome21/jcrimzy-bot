"use strict";

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const { getClient } = require("../../client/instance");
const { botState, saveBotState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");

const { createSafeInterval } = require("../../utils/scheduler");
const { COLORS } = require("../../constants/colors");

let giveawayWatcher = null;

const getGiveawayEntries = (giveaway) => Object.keys(giveaway.entries || {});

const getGiveawayEntryCount = (giveaway) =>
  giveaway.entriesPruned ? giveaway.entryCount || 0 : getGiveawayEntries(giveaway).length;

const createGiveawayEmbed = (giveaway) => {
  const entries = getGiveawayEntryCount(giveaway);
  const ended = giveaway.ended;
  const endLine = ended
    ? `• Ended at: <t:${Math.floor(giveaway.endedAt / 1000)}:F> (<t:${Math.floor(
        giveaway.endedAt / 1000
      )}:R>)`
    : `• Ends: <t:${Math.floor(giveaway.endsAt / 1000)}:F> (<t:${Math.floor(
        giveaway.endsAt / 1000
      )}:R>)`;

  const body = [
    `• Hosted by <@${giveaway.hostId}>`,
    endLine,
    `• Winners: **${giveaway.winners}**`,
    `• Participants: **${entries}**`,
    ...(giveaway.minInvites > 0 ? [`• Minimum Invites: **${giveaway.minInvites}**`] : []),
    ``,
    `• ID: \`${giveaway.id}\``
  ];

  if (ended) {
    const winners =
      giveaway.winnerIds && giveaway.winnerIds.length
        ? giveaway.winnerIds.map((id) => `<@${id}>`).join(", ")
        : "No winners";
    body.push("", `⏰ This giveaway has ended.\nWinners: ${winners}`);
  }

  return createCoolEmbed({
    title: giveaway.prize,
    color: ended ? COLORS.brand : COLORS.brand,
    description: body.join("\n")
  });
};

const createGiveawayComponents = (giveaway) => {
  const ended = giveaway.ended;
  const buttons = [
    new ButtonBuilder()
      .setCustomId(`giveaway:enter:${giveaway.id}`)
      .setLabel("🎉 Entry")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(ended),
    new ButtonBuilder()
      .setCustomId(`giveaway:participants:${giveaway.id}`)
      .setLabel("👥 Participants")
      .setStyle(ButtonStyle.Secondary)
  ];

  if (giveaway.messageId) {
    buttons.push(
      new ButtonBuilder()
        .setLabel("Giveaway Link")
        .setStyle(ButtonStyle.Link)
        .setURL(
          `https://discord.com/channels/${giveaway.guildId}/${giveaway.channelId}/${giveaway.messageId}`
        )
    );
  }

  return [new ActionRowBuilder().addComponents(...buttons)];
};

const pickRandomWinners = (participants, winnersCount) => {
  const pool = [...participants];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(winnersCount, pool.length));
};

const updateGiveawayMessage = async (guild, giveaway) => {
  const channel = await guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return;
  const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
  if (!message) return;
  await message
    .edit(
      withBrandAssets(
        {
          embeds: [createGiveawayEmbed(giveaway)],
          components: createGiveawayComponents(giveaway)
        },
        message
      )
    )
    .catch(() => null);
};

const endGiveaway = async (guild, giveawayId) => {
  const giveaway = botState.giveaways[giveawayId];
  if (!giveaway || giveaway.ended) return;

  giveaway.ended = true;
  giveaway.endedAt = Date.now();
  const participants = getGiveawayEntries(giveaway);
  giveaway.winnerIds = pickRandomWinners(participants, giveaway.winners);
  saveBotState(botState);

  const channel = await guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return;
  await updateGiveawayMessage(guild, giveaway);

  if (giveaway.winnerIds.length) {
    const winnersMentions = giveaway.winnerIds.map((id) => `<@${id}>`).join(", ");
    await channel
      .send(`🏆 The winner is ${winnersMentions}, you won the **${giveaway.prize}**.`)
      .catch(() => null);
  } else {
    await channel
      .send(`⏰ Giveaway ended: **${giveaway.prize}**. No valid entries.`)
      .catch(() => null);
  }
};

const rerollGiveaway = async (guild, giveawayId) => {
  const giveaway = botState.giveaways[giveawayId];

  if (!giveaway) {
    return { success: false, message: "❌ Giveaway not found." };
  }

  if (!giveaway.ended) {
    return { success: false, message: "❌ This giveaway has not ended yet." };
  }

  if (giveaway.entriesPruned) {
    return {
      success: false,
      message: "❌ This giveaway is too old to reroll: its entrant list was cleaned up."
    };
  }

  const participants = getGiveawayEntries(giveaway);
  const previousWinners = new Set(giveaway.winnerIds || []);
  const eligibleParticipants = participants.filter((id) => !previousWinners.has(id));

  if (!eligibleParticipants.length) {
    return { success: false, message: "❌ There are no eligible participants left to reroll." };
  }

  giveaway.winnerIds = pickRandomWinners(eligibleParticipants, giveaway.winners);
  saveBotState(botState);

  await updateGiveawayMessage(guild, giveaway);

  const channel = await guild.channels.fetch(giveaway.channelId).catch(() => null);
  if (channel && channel.isTextBased() && giveaway.winnerIds.length) {
    const winnersMentions = giveaway.winnerIds.map((id) => `<@${id}>`).join(", ");
    await channel
      .send(
        `🔄 Giveaway rerolled!\n🏆 New winner${giveaway.winnerIds.length > 1 ? "s" : ""}: ${winnersMentions}, you won the **${giveaway.prize}**!`
      )
      .catch(() => null);
  }

  return { success: true, winnerIds: giveaway.winnerIds };
};

const startGiveawayWatcher = () => {
  if (giveawayWatcher) clearInterval(giveawayWatcher);
  giveawayWatcher = createSafeInterval(
    "giveaway-watcher",
    async () => {
      const pending = Object.values(botState.giveaways).filter(
        (giveaway) => !giveaway.ended && Date.now() >= giveaway.endsAt
      );
      if (!pending.length) return;

      for (const giveaway of pending) {
        const guild =
          getClient().guilds.cache.get(giveaway.guildId) ||
          (await getClient()
            .guilds.fetch(giveaway.guildId)
            .catch(() => null));
        if (!guild) continue;
        try {
          await endGiveaway(guild, giveaway.id);
        } catch (error) {
          console.error(`Failed to end giveaway ${giveaway.id}:`, error);
        }
      }
    },
    15000
  );
};

const stopGiveawayWatcher = () => {
  if (giveawayWatcher) clearInterval(giveawayWatcher);
  giveawayWatcher = null;
};

module.exports = {
  getGiveawayEntries,
  createGiveawayEmbed,
  createGiveawayComponents,
  pickRandomWinners,
  updateGiveawayMessage,
  endGiveaway,
  rerollGiveaway,
  startGiveawayWatcher,
  stopGiveawayWatcher
};
