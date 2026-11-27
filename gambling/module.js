"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags
} = require("discord.js");
const { GamblingDatabase, clone } = require("./database");
const { withBrandAssets } = require("../brand-assets");
const {
  DEFAULT_GAMBLING_CHANNEL_ID,
  DEFAULT_DATA_FILE,
  MAX_CURRENCY_AMOUNT,
  STARTER_VALUES,
  DEFAULT_LIMITS,
  REWARD_VALUES,
  DEFAULT_COOLDOWNS_SECONDS,
  GAME_NAMES,
  SHOP_ITEMS,
  PLAYER_HELP_CATEGORIES,
  ADMIN_HELP_CATEGORIES,
  ROULETTE_RED_NUMBERS
} = require("./config");

const LEGACY_DEFAULT_MAX_BET = 2_000_000;

const { COLORS } = require("../src/constants/colors");

const COLOR_SUCCESS = COLORS.success;
const COLOR_ERROR = COLORS.danger;
const COLOR_INFO = COLORS.brand;
const COLOR_WARN = COLORS.warning;

const currencyFormatter = new Intl.NumberFormat("en-US");
const formatCurrency = (value) =>
  `$${currencyFormatter.format(Math.max(0, Math.floor(value || 0)))}`;
const formatPercent = (value) => `${(value * 100).toFixed(1)}%`;

const nowMs = () => Date.now();
const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randomPick = (values) => values[Math.floor(Math.random() * values.length)];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toSafeInt = (value, fallback = 0) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  if (!Number.isSafeInteger(Math.floor(n))) return fallback;
  return Math.floor(n);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MEMBER_ROLE_HAS = (interaction, roleId) => {
  const roles = interaction.member && interaction.member.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.includes(roleId);
  return Boolean(roles.cache && roles.cache.has(roleId));
};

const amountInputToNumber = (rawInput, available) => {
  const text = String(rawInput || "")
    .trim()
    .toLowerCase();

  if (!text) {
    return { ok: false, error: "Amount is required." };
  }

  if (text === "all" || text === "max") {
    return { ok: true, amount: Math.floor(available) };
  }

  if (text === "half") {
    return { ok: true, amount: Math.floor(available / 2) };
  }

  if (!/^\d+$/.test(text)) {
    return { ok: false, error: "Amount must be a whole number, `all`, or `half`." };
  }

  const amount = Number(text);
  if (!Number.isSafeInteger(amount)) {
    return { ok: false, error: "Amount is too large." };
  }

  return { ok: true, amount };
};

const getDurationText = (ms) => {
  let sec = Math.max(0, Math.floor(ms / 1000));
  if (!sec) return "0s";
  const parts = [];
  const units = [
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
    ["s", 1]
  ];
  for (const [label, div] of units) {
    const value = Math.floor(sec / div);
    if (!value) continue;
    parts.push(`${value}${label}`);
    sec -= value * div;
    if (parts.length >= 3) break;
  }
  return parts.join(" ");
};

const createEmbed = ({
  title,
  description,
  color = COLOR_INFO,
  fields = [],
  thumbnail,
  footer
}) => {
  const embed = new EmbedBuilder().setTitle(title).setColor(color).setTimestamp();
  if (description) embed.setDescription(description);
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (fields.length) embed.addFields(fields);
  if (footer) embed.setFooter({ text: footer });
  return embed;
};

const isUserTemporaryFailure = (error) => {
  const status = Number(error?.status || error?.rawError?.status || 0);
  if (status === 429 || status >= 500) return true;
  const code = Number(error?.code || error?.rawError?.code || 0);
  if (code === 50013 || code === 50007) return false;
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("timed out") || message.includes("rate limit") || message.includes("network")
  );
};

const deepMergeCooldowns = (value) => ({
  ...DEFAULT_COOLDOWNS_SECONDS,
  ...(value && typeof value === "object" ? value : {})
});

const normalizeSettings = (raw, defaults) => {
  const settings = raw && typeof raw === "object" ? raw : {};
  const minBet = clamp(toSafeInt(settings.minBet, defaults.minBet), 1, MAX_CURRENCY_AMOUNT);
  const requestedMaxBet = toSafeInt(settings.maxBet, defaults.maxBet);
  const maxBetSource =
    !Object.prototype.hasOwnProperty.call(settings, "maxBet") ||
    requestedMaxBet === LEGACY_DEFAULT_MAX_BET
      ? defaults.maxBet
      : requestedMaxBet;
  const maxBet = clamp(maxBetSource, minBet, MAX_CURRENCY_AMOUNT);

  return {
    enabled: settings.enabled !== false,
    channelId:
      typeof settings.channelId === "string" && settings.channelId
        ? settings.channelId
        : defaults.channelId,
    logChannelId:
      typeof settings.logChannelId === "string" && settings.logChannelId
        ? settings.logChannelId
        : defaults.logChannelId || null,
    minBet,
    maxBet,
    minTransfer: clamp(toSafeInt(settings.minTransfer, defaults.minTransfer), 1, 100_000_000),
    maxTransfer: clamp(toSafeInt(settings.maxTransfer, defaults.maxTransfer), 1, 100_000_000),
    maxHistoryEntries: clamp(
      toSafeInt(settings.maxHistoryEntries, defaults.maxHistoryEntries),
      500,
      50_000
    ),
    minAccountAgeHoursForRiskyActions: clamp(
      toSafeInt(
        settings.minAccountAgeHoursForRiskyActions,
        defaults.minAccountAgeHoursForRiskyActions
      ),
      0,
      24 * 365
    ),
    robTargetMinWallet: clamp(
      toSafeInt(settings.robTargetMinWallet, defaults.robTargetMinWallet),
      1,
      100_000_000
    ),
    cooldowns: deepMergeCooldowns(settings.cooldowns),
    lockedGames:
      settings.lockedGames && typeof settings.lockedGames === "object" ? settings.lockedGames : {}
  };
};

const createProfileDefaults = ({ userId, guildId }) => ({
  userId,
  guildId,
  wallet: STARTER_VALUES.wallet,
  bank: STARTER_VALUES.bank,
  bankCapacity: STARTER_VALUES.bankCapacity,
  totalWon: 0,
  totalLost: 0,
  totalGambled: 0,
  totalEarned: 0,
  totalPaid: 0,
  totalReceived: 0,
  totalDeposited: 0,
  totalWithdrawn: 0,
  wins: 0,
  losses: 0,
  gamesPlayed: 0,
  biggestWin: 0,
  biggestLoss: 0,
  streak: 0,
  bestWinStreak: 0,
  totalRobSuccess: 0,
  totalRobFail: 0,
  level: STARTER_VALUES.level,
  xp: STARTER_VALUES.xp,
  prestige: STARTER_VALUES.prestige,
  reputation: STARTER_VALUES.reputation,
  items: {},
  cooldowns: {},
  rewards: {
    dailyLastClaim: 0,
    weeklyLastClaim: 0,
    monthlyLastClaim: 0
  },
  effects: {
    luckyCharmUntil: 0,
    rewardBoostUntil: 0,
    robberyBonus: 0,
    shieldCharges: 0,
    profileBadge: false
  },
  createdAt: nowMs(),
  updatedAt: nowMs()
});

const sanitizeProfile = (raw, userId, guildId) => {
  const profile = raw && typeof raw === "object" ? raw : createProfileDefaults({ userId, guildId });

  profile.userId = String(userId);
  profile.guildId = String(guildId);
  profile.wallet = clamp(toSafeInt(profile.wallet, STARTER_VALUES.wallet), 0, MAX_CURRENCY_AMOUNT);
  profile.bank = clamp(toSafeInt(profile.bank, STARTER_VALUES.bank), 0, MAX_CURRENCY_AMOUNT);
  profile.bankCapacity = clamp(
    toSafeInt(profile.bankCapacity, STARTER_VALUES.bankCapacity),
    1000,
    MAX_CURRENCY_AMOUNT
  );
  profile.totalWon = clamp(toSafeInt(profile.totalWon, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalLost = clamp(toSafeInt(profile.totalLost, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalGambled = clamp(toSafeInt(profile.totalGambled, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalEarned = clamp(toSafeInt(profile.totalEarned, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalPaid = clamp(toSafeInt(profile.totalPaid, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalReceived = clamp(toSafeInt(profile.totalReceived, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalDeposited = clamp(toSafeInt(profile.totalDeposited, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.totalWithdrawn = clamp(toSafeInt(profile.totalWithdrawn, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.wins = clamp(toSafeInt(profile.wins, 0), 0, 5_000_000);
  profile.losses = clamp(toSafeInt(profile.losses, 0), 0, 5_000_000);
  profile.gamesPlayed = clamp(toSafeInt(profile.gamesPlayed, 0), 0, 10_000_000);
  profile.biggestWin = clamp(toSafeInt(profile.biggestWin, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.biggestLoss = clamp(toSafeInt(profile.biggestLoss, 0), 0, MAX_CURRENCY_AMOUNT);
  profile.streak = clamp(toSafeInt(profile.streak, 0), -1_000_000, 1_000_000);
  profile.bestWinStreak = clamp(toSafeInt(profile.bestWinStreak, 0), 0, 1_000_000);
  profile.totalRobSuccess = clamp(toSafeInt(profile.totalRobSuccess, 0), 0, 5_000_000);
  profile.totalRobFail = clamp(toSafeInt(profile.totalRobFail, 0), 0, 5_000_000);
  profile.level = clamp(toSafeInt(profile.level, STARTER_VALUES.level), 1, 10_000);
  profile.xp = clamp(toSafeInt(profile.xp, STARTER_VALUES.xp), 0, 10_000_000_000);
  profile.prestige = clamp(toSafeInt(profile.prestige, STARTER_VALUES.prestige), 0, 1000);
  profile.reputation = clamp(
    toSafeInt(profile.reputation, STARTER_VALUES.reputation),
    -100_000,
    100_000
  );
  profile.items = profile.items && typeof profile.items === "object" ? profile.items : {};
  profile.cooldowns =
    profile.cooldowns && typeof profile.cooldowns === "object" ? profile.cooldowns : {};
  profile.rewards = profile.rewards && typeof profile.rewards === "object" ? profile.rewards : {};
  profile.effects = profile.effects && typeof profile.effects === "object" ? profile.effects : {};

  profile.rewards.dailyLastClaim = toSafeInt(profile.rewards.dailyLastClaim, 0);
  profile.rewards.weeklyLastClaim = toSafeInt(profile.rewards.weeklyLastClaim, 0);
  profile.rewards.monthlyLastClaim = toSafeInt(profile.rewards.monthlyLastClaim, 0);

  profile.effects.luckyCharmUntil = toSafeInt(profile.effects.luckyCharmUntil, 0);
  profile.effects.rewardBoostUntil = toSafeInt(profile.effects.rewardBoostUntil, 0);
  profile.effects.robberyBonus = clamp(Number(profile.effects.robberyBonus || 0), 0, 0.25);
  profile.effects.shieldCharges = clamp(toSafeInt(profile.effects.shieldCharges, 0), 0, 1000);
  profile.effects.profileBadge = Boolean(profile.effects.profileBadge);

  profile.createdAt = toSafeInt(profile.createdAt, nowMs());
  profile.updatedAt = nowMs();
  return profile;
};

const createTransactionId = () => crypto.randomUUID();

const appendTransaction = (guild, settings, tx) => {
  if (!Array.isArray(guild.transactions)) guild.transactions = [];
  guild.transactions.push({
    id: createTransactionId(),
    timestamp: nowMs(),
    ...tx
  });
  const max = settings.maxHistoryEntries;
  if (guild.transactions.length > max) {
    guild.transactions.splice(0, guild.transactions.length - max);
  }
};

const addXp = (profile, amount) => {
  const gain = Math.max(0, toSafeInt(amount, 0));
  if (!gain) return;
  profile.xp += gain;
  const newLevel = Math.floor(profile.xp / 800) + 1;
  profile.level = Math.max(profile.level, newLevel);
};

const clearExpiredEffects = (profile) => {
  const now = nowMs();
  if (profile.effects.luckyCharmUntil && profile.effects.luckyCharmUntil <= now) {
    profile.effects.luckyCharmUntil = 0;
  }
  if (profile.effects.rewardBoostUntil && profile.effects.rewardBoostUntil <= now) {
    profile.effects.rewardBoostUntil = 0;
  }
};

const getRewardMultiplier = (profile) => {
  clearExpiredEffects(profile);
  return profile.effects.rewardBoostUntil > nowMs() ? 1.2 : 1;
};

const getGamblingMultiplier = (profile) => {
  clearExpiredEffects(profile);
  return profile.effects.luckyCharmUntil > nowMs() ? 1.08 : 1;
};

const incrementItem = (profile, itemId, amount) => {
  const current = toSafeInt(profile.items[itemId], 0);
  profile.items[itemId] = current + amount;
};

const decrementItem = (profile, itemId, amount) => {
  const current = toSafeInt(profile.items[itemId], 0);
  if (current < amount) return false;
  const next = current - amount;
  if (next <= 0) {
    delete profile.items[itemId];
  } else {
    profile.items[itemId] = next;
  }
  return true;
};

const getItemAmount = (profile, itemId) => toSafeInt(profile.items[itemId], 0);

const consumeCooldown = (profile, settings, command) => {
  const cooldownSec = toSafeInt(settings.cooldowns[command], 0);
  if (cooldownSec <= 0) return { ok: true, remainingMs: 0 };
  const now = nowMs();
  const nextAllowedAt = toSafeInt(profile.cooldowns[command], 0);
  if (nextAllowedAt > now) {
    return { ok: false, remainingMs: nextAllowedAt - now };
  }
  profile.cooldowns[command] = now + cooldownSec * 1000;
  return { ok: true, remainingMs: 0 };
};

const markGameOutcome = (profile, { game, bet, payout }) => {
  const wager = Math.max(0, toSafeInt(bet, 0));
  const returned = Math.max(0, toSafeInt(payout, 0));
  const profit = returned - wager;

  profile.gamesPlayed += 1;
  profile.totalGambled += wager;

  if (profit > 0) {
    profile.wins += 1;
    profile.totalWon += profit;
    profile.streak = profile.streak >= 0 ? profile.streak + 1 : 1;
    profile.bestWinStreak = Math.max(profile.bestWinStreak, profile.streak);
    profile.biggestWin = Math.max(profile.biggestWin, profit);
    profile.reputation = clamp(
      profile.reputation + Math.max(1, Math.floor(profit / 3000)),
      -100_000,
      100_000
    );
  } else if (profit < 0) {
    profile.losses += 1;
    profile.totalLost += Math.abs(profit);
    profile.streak = profile.streak <= 0 ? profile.streak - 1 : -1;
    profile.biggestLoss = Math.max(profile.biggestLoss, Math.abs(profit));
    profile.reputation = clamp(
      profile.reputation - Math.max(1, Math.floor(Math.abs(profit) / 2500)),
      -100_000,
      100_000
    );
  } else {
    profile.streak = 0;
  }

  addXp(profile, Math.max(5, Math.floor(wager / 40)));
  profile.lastGame = { game, bet: wager, payout: returned, at: nowMs() };
};

const weightedPick = (entries) => {
  const totalWeight = entries.reduce((sum, item) => sum + item.weight, 0);
  let value = Math.random() * totalWeight;
  for (const item of entries) {
    value -= item.weight;
    if (value <= 0) return item;
  }
  return entries[entries.length - 1];
};

const rouletteColor = (number) => {
  if (number === 0) return "green";
  return ROULETTE_RED_NUMBERS.has(number) ? "red" : "black";
};

const buildDeck = () => {
  const suits = ["♠", "♥", "♦", "♣"];
  const ranks = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  const cards = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      cards.push({ suit, rank });
    }
  }
  for (let i = cards.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
};

const cardLabel = (card) => {
  const map = { 11: "J", 12: "Q", 13: "K", 14: "A" };
  return `${map[card.rank] || card.rank}${card.suit}`;
};

const blackjackValue = (hand) => {
  let total = 0;
  let aces = 0;
  for (const card of hand) {
    if (card.rank >= 11 && card.rank <= 13) {
      total += 10;
    } else if (card.rank === 14) {
      total += 11;
      aces += 1;
    } else {
      total += card.rank;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return {
    total,
    isBust: total > 21,
    isBlackjack: hand.length === 2 && total === 21
  };
};

const pokerHandResult = (cards) => {
  const rankCounts = new Map();
  const suits = new Set();
  const ranks = cards.map((card) => card.rank).sort((a, b) => a - b);

  for (const card of cards) {
    rankCounts.set(card.rank, (rankCounts.get(card.rank) || 0) + 1);
    suits.add(card.suit);
  }

  const counts = [...rankCounts.values()].sort((a, b) => b - a);
  const uniqueRanks = [...new Set(ranks)];
  const isFlush = suits.size === 1;
  const isStraight =
    uniqueRanks.length === 5 &&
    (uniqueRanks[4] - uniqueRanks[0] === 4 ||
      JSON.stringify(uniqueRanks) === JSON.stringify([2, 3, 4, 5, 14]));

  if (isStraight && isFlush && Math.max(...ranks) === 14 && Math.min(...ranks) === 10) {
    return { name: "Royal Flush", multiplier: 40 };
  }
  if (isStraight && isFlush) return { name: "Straight Flush", multiplier: 20 };
  if (counts[0] === 4) return { name: "Four of a Kind", multiplier: 12 };
  if (counts[0] === 3 && counts[1] === 2) return { name: "Full House", multiplier: 7 };
  if (isFlush) return { name: "Flush", multiplier: 5 };
  if (isStraight) return { name: "Straight", multiplier: 4 };
  if (counts[0] === 3) return { name: "Three of a Kind", multiplier: 3 };
  if (counts[0] === 2 && counts[1] === 2) return { name: "Two Pair", multiplier: 2.2 };
  if (counts[0] === 2) return { name: "Pair", multiplier: 1.4 };
  return { name: "High Card", multiplier: 0 };
};

const minesMultiplier = (mineCount, revealedCount) => {
  const total = 9;
  const safeTiles = total - mineCount;
  let multiplier = 1;
  for (let i = 0; i < revealedCount; i += 1) {
    multiplier *= (total - i) / (safeTiles - i);
  }
  multiplier *= 0.96;
  return Math.max(1, Number(multiplier.toFixed(2)));
};

const parseRouletteChoice = (choiceRaw, numberInput) => {
  const choice = String(choiceRaw || "").toLowerCase();
  if (choice === "number") {
    if (!Number.isInteger(numberInput) || numberInput < 0 || numberInput > 36) {
      return { ok: false, error: "For number bets, set `number` between 0 and 36." };
    }
    return { ok: true, type: "number", number: numberInput };
  }

  const allowed = new Set([
    "red",
    "black",
    "odd",
    "even",
    "low",
    "high",
    "dozen1",
    "dozen2",
    "dozen3",
    "column1",
    "column2",
    "column3"
  ]);

  if (!allowed.has(choice)) {
    return { ok: false, error: "Invalid roulette choice." };
  }

  return { ok: true, type: choice };
};

const determineRoulettePayoutMultiplier = (betChoice, rolled) => {
  if (betChoice.type === "number") {
    return betChoice.number === rolled ? 36 : 0;
  }

  if (betChoice.type === "red" || betChoice.type === "black") {
    if (rolled === 0) return 0;
    return rouletteColor(rolled) === betChoice.type ? 2 : 0;
  }

  if (betChoice.type === "odd") {
    if (rolled === 0) return 0;
    return rolled % 2 === 1 ? 2 : 0;
  }
  if (betChoice.type === "even") {
    if (rolled === 0) return 0;
    return rolled % 2 === 0 ? 2 : 0;
  }
  if (betChoice.type === "low") {
    return rolled >= 1 && rolled <= 18 ? 2 : 0;
  }
  if (betChoice.type === "high") {
    return rolled >= 19 && rolled <= 36 ? 2 : 0;
  }
  if (betChoice.type === "dozen1") {
    return rolled >= 1 && rolled <= 12 ? 3 : 0;
  }
  if (betChoice.type === "dozen2") {
    return rolled >= 13 && rolled <= 24 ? 3 : 0;
  }
  if (betChoice.type === "dozen3") {
    return rolled >= 25 && rolled <= 36 ? 3 : 0;
  }
  if (betChoice.type === "column1") {
    return rolled > 0 && rolled % 3 === 1 ? 3 : 0;
  }
  if (betChoice.type === "column2") {
    return rolled > 0 && rolled % 3 === 2 ? 3 : 0;
  }
  if (betChoice.type === "column3") {
    return rolled > 0 && rolled % 3 === 0 ? 3 : 0;
  }
  return 0;
};

const createShopChoices = () =>
  Object.values(SHOP_ITEMS).map((item) => ({
    name: item.name,
    value: item.id
  }));

const createGamblingCommands = () => {
  const itemChoices = createShopChoices();

  return [
    new SlashCommandBuilder()
      .setName("gamblinghelp")
      .setDescription("View all player gambling/economy commands."),
    new SlashCommandBuilder()
      .setName("gamblingadminhelp")
      .setDescription("View all gambling admin commands."),
    new SlashCommandBuilder()
      .setName("balance")
      .setDescription("Show wallet, bank, and net worth.")
      .addUserOption((option) =>
        option
          .setName("user")
          .setDescription("User to check (defaults to yourself)")
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName("deposit")
      .setDescription("Deposit currency into your bank.")
      .addStringOption((option) =>
        option.setName("amount").setDescription("Amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("withdraw")
      .setDescription("Withdraw currency from your bank.")
      .addStringOption((option) =>
        option.setName("amount").setDescription("Amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("pay")
      .setDescription("Transfer wallet currency to another user.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("amount").setDescription("Amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder().setName("daily").setDescription("Claim your daily reward."),
    new SlashCommandBuilder().setName("weekly").setDescription("Claim your weekly reward."),
    new SlashCommandBuilder().setName("monthly").setDescription("Claim your monthly reward."),
    new SlashCommandBuilder().setName("work").setDescription("Work and earn currency."),
    new SlashCommandBuilder().setName("beg").setDescription("Beg for a small random reward."),
    new SlashCommandBuilder()
      .setName("crime")
      .setDescription("Risk losing money for a chance at bigger profit."),
    new SlashCommandBuilder()
      .setName("rob")
      .setDescription("Attempt to rob another player.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("inventory")
      .setDescription("View item inventory.")
      .addUserOption((option) =>
        option
          .setName("user")
          .setDescription("User to check (defaults to yourself)")
          .setRequired(false)
      ),
    new SlashCommandBuilder().setName("shop").setDescription("View the gambling item shop."),
    new SlashCommandBuilder()
      .setName("buy")
      .setDescription("Buy an item from the shop.")
      .addStringOption((option) =>
        option
          .setName("item")
          .setDescription("Item id")
          .setRequired(true)
          .addChoices(...itemChoices)
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("Amount (default 1)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(100)
      ),
    new SlashCommandBuilder()
      .setName("use")
      .setDescription("Use an item from your inventory.")
      .addStringOption((option) =>
        option
          .setName("item")
          .setDescription("Item id")
          .setRequired(true)
          .addChoices(...itemChoices)
      ),
    new SlashCommandBuilder()
      .setName("giveitem")
      .setDescription("Give an item to another player.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("item")
          .setDescription("Item id")
          .setRequired(true)
          .addChoices(...itemChoices)
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("Amount (default 1)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(100)
      ),
    new SlashCommandBuilder()
      .setName("dice")
      .setDescription("Roll the dice with a bet.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("prediction")
          .setDescription("Optional prediction from 1 to 6")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(6)
      ),
    new SlashCommandBuilder()
      .setName("slots")
      .setDescription("Spin weighted slots with jackpot chances.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("blackjack")
      .setDescription("Play interactive blackjack.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("roulette")
      .setDescription("Place a roulette bet.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("choice")
          .setDescription("Roulette bet type")
          .setRequired(true)
          .addChoices(
            { name: "Red", value: "red" },
            { name: "Black", value: "black" },
            { name: "Odd", value: "odd" },
            { name: "Even", value: "even" },
            { name: "Low (1-18)", value: "low" },
            { name: "High (19-36)", value: "high" },
            { name: "Dozen 1 (1-12)", value: "dozen1" },
            { name: "Dozen 2 (13-24)", value: "dozen2" },
            { name: "Dozen 3 (25-36)", value: "dozen3" },
            { name: "Column 1", value: "column1" },
            { name: "Column 2", value: "column2" },
            { name: "Column 3", value: "column3" },
            { name: "Specific Number", value: "number" }
          )
      )
      .addIntegerOption((option) =>
        option
          .setName("number")
          .setDescription("Required if choice is Specific Number (0-36)")
          .setRequired(false)
          .setMinValue(0)
          .setMaxValue(36)
      ),
    new SlashCommandBuilder()
      .setName("mines")
      .setDescription("Interactive mines game.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("mines_count")
          .setDescription("Mine count (default 3)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(5)
      ),
    new SlashCommandBuilder()
      .setName("higherlower")
      .setDescription("Interactive higher or lower card game.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("rpsbet")
      .setDescription("Play rock-paper-scissors for money.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("choice")
          .setDescription("Your RPS choice")
          .setRequired(true)
          .addChoices(
            { name: "Rock", value: "rock" },
            { name: "Paper", value: "paper" },
            { name: "Scissors", value: "scissors" }
          )
      ),
    new SlashCommandBuilder()
      .setName("crash")
      .setDescription("Crash simulation with optional cashout target.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addNumberOption((option) =>
        option
          .setName("cashout_target")
          .setDescription("Auto cashout target multiplier (1.01 - 10)")
          .setRequired(false)
          .setMinValue(1.01)
          .setMaxValue(10)
      ),
    new SlashCommandBuilder()
      .setName("poker")
      .setDescription("Single-player simplified poker hand.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("wheel")
      .setDescription("Spin the wheel for random multipliers.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("guessnumber")
      .setDescription("Guess a number between 1 and 10.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("number")
          .setDescription("Your guess (1-10)")
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(10)
      ),
    new SlashCommandBuilder()
      .setName("doubleornothing")
      .setDescription("50/50 chance to double your bet.")
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("duelbet")
      .setDescription("Challenge another user to a bet duel.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Challenged user").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("rpsduel")
      .setDescription("Challenge another user to a RPS duel.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Challenged user").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("coinflipduel")
      .setDescription("Challenge another user to a coinflip duel.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Challenged user").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("bet").setDescription("Bet amount, or `all` / `half`").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("choice")
          .setDescription("Your side for the duel")
          .setRequired(true)
          .addChoices({ name: "Heads", value: "heads" }, { name: "Tails", value: "tails" })
      ),
    new SlashCommandBuilder()
      .setName("setbalance")
      .setDescription("Admin: set a player's wallet balance.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("New wallet amount")
          .setRequired(true)
          .setMinValue(0)
      ),
    new SlashCommandBuilder()
      .setName("addmoney")
      .setDescription("Admin: add wallet money.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("Amount to add").setRequired(true).setMinValue(1)
      ),
    new SlashCommandBuilder()
      .setName("removemoney")
      .setDescription("Admin: remove wallet money.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("Amount to remove").setRequired(true).setMinValue(1)
      ),
    new SlashCommandBuilder()
      .setName("setbank")
      .setDescription("Admin: set player's bank balance.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("New bank amount").setRequired(true).setMinValue(0)
      ),
    new SlashCommandBuilder()
      .setName("setwins")
      .setDescription("Admin: set player's win count.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("New wins value").setRequired(true).setMinValue(0)
      ),
    new SlashCommandBuilder()
      .setName("resetgamblingprofile")
      .setDescription("Admin: reset a player's gambling profile.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("resetcooldown")
      .setDescription("Admin: reset player cooldown for command or all.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addStringOption((option) =>
        option.setName("command_or_all").setDescription("Command name or `all`").setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("giveitemadmin")
      .setDescription("Admin: give item(s) to a player.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("item")
          .setDescription("Item id")
          .setRequired(true)
          .addChoices(...itemChoices)
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("Amount (default 1)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(1000)
      ),
    new SlashCommandBuilder()
      .setName("removeitemadmin")
      .setDescription("Admin: remove item(s) from a player.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("item")
          .setDescription("Item id")
          .setRequired(true)
          .addChoices(...itemChoices)
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("Amount (default 1)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(1000)
      ),
    new SlashCommandBuilder()
      .setName("setchannelgambling")
      .setDescription("Admin: set gambling command channel.")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Gambling channel")
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildText)
      ),
    new SlashCommandBuilder()
      .setName("enablegambling")
      .setDescription("Admin: enable gambling system."),
    new SlashCommandBuilder()
      .setName("disablegambling")
      .setDescription("Admin: disable gambling system."),
    new SlashCommandBuilder()
      .setName("setgamblingcooldown")
      .setDescription("Admin: set cooldown for one gambling command.")
      .addStringOption((option) =>
        option.setName("command").setDescription("Command name").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("seconds")
          .setDescription("Cooldown in seconds")
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(604800)
      ),
    new SlashCommandBuilder()
      .setName("setminbet")
      .setDescription("Admin: set global minimum bet.")
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("New minimum bet").setRequired(true).setMinValue(1)
      ),
    new SlashCommandBuilder()
      .setName("setmaxbet")
      .setDescription("Admin: set global maximum bet.")
      .addIntegerOption((option) =>
        option.setName("amount").setDescription("New maximum bet").setRequired(true).setMinValue(1)
      ),
    new SlashCommandBuilder()
      .setName("viewgamblingstats")
      .setDescription("Admin: view server gambling statistics."),
    new SlashCommandBuilder()
      .setName("viewplayertransactions")
      .setDescription("Admin: view a player's transaction history.")
      .addUserOption((option) =>
        option.setName("user").setDescription("Target user").setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("limit")
          .setDescription("How many recent entries (default 10)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(25)
      ),
    new SlashCommandBuilder()
      .setName("wipeeconomyconfirm")
      .setDescription("Admin: wipe the whole gambling economy after confirmation."),
    new SlashCommandBuilder()
      .setName("lockgame")
      .setDescription("Admin: disable one game command.")
      .addStringOption((option) =>
        option
          .setName("game")
          .setDescription("Game command")
          .setRequired(true)
          .addChoices(...GAME_NAMES.map((name) => ({ name, value: name })))
      ),
    new SlashCommandBuilder()
      .setName("unlockgame")
      .setDescription("Admin: re-enable one game command.")
      .addStringOption((option) =>
        option
          .setName("game")
          .setDescription("Game command")
          .setRequired(true)
          .addChoices(...GAME_NAMES.map((name) => ({ name, value: name })))
      )
  ];
};

const PLAYER_COMMANDS = new Set([
  "gamblinghelp",
  "balance",
  "deposit",
  "withdraw",
  "pay",
  "daily",
  "weekly",
  "monthly",
  "work",
  "beg",
  "crime",
  "rob",
  "inventory",
  "shop",
  "buy",
  "use",
  "giveitem",
  "dice",
  "slots",
  "blackjack",
  "roulette",
  "mines",
  "higherlower",
  "rpsbet",
  "crash",
  "poker",
  "wheel",
  "guessnumber",
  "doubleornothing",
  "duelbet",
  "rpsduel",
  "coinflipduel"
]);

const ADMIN_COMMANDS = new Set([
  "gamblingadminhelp",
  "setbalance",
  "addmoney",
  "removemoney",
  "setbank",
  "setwins",
  "resetgamblingprofile",
  "resetcooldown",
  "giveitemadmin",
  "removeitemadmin",
  "setchannelgambling",
  "enablegambling",
  "disablegambling",
  "setgamblingcooldown",
  "setminbet",
  "setmaxbet",
  "viewgamblingstats",
  "viewplayertransactions",
  "wipeeconomyconfirm",
  "lockgame",
  "unlockgame"
]);

const CASINO_COMMANDS = new Set([
  "coinflip",
  "dice",
  "slots",
  "blackjack",
  "roulette",
  "mines",
  "higherlower",
  "rpsbet",
  "crash",
  "poker",
  "wheel",
  "guessnumber",
  "doubleornothing",
  "duelbet",
  "rpsduel",
  "coinflipduel"
]);

const MANAGED_COMMANDS = new Set([
  ...PLAYER_COMMANDS,
  ...ADMIN_COMMANDS,
  "coinflip",
  "leaderboard",
  "profile"
]);

const buildHelpText = (categories) =>
  categories
    .map(
      (category) =>
        `**${category.title}**\n${category.commands.map((entry) => `${entry[0]} — ${entry[1]}`).join("\n")}`
    )
    .join("\n\n");

const createMinesButtons = (game, revealAll = false, disableAll = false) => {
  const rows = [];
  for (let row = 0; row < 3; row += 1) {
    const actionRow = new ActionRowBuilder();
    for (let col = 0; col < 3; col += 1) {
      const index = row * 3 + col;
      const isRevealed = game.revealed.has(index);
      const isMine = game.mines.has(index);
      const label = revealAll && isMine ? "💣" : isRevealed ? "💎" : revealAll ? "•" : "?";
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`gbl:mines:pick:${game.id}:${index}`)
          .setLabel(label)
          .setStyle(
            isRevealed
              ? ButtonStyle.Success
              : isMine && revealAll
                ? ButtonStyle.Danger
                : ButtonStyle.Secondary
          )
          .setDisabled(disableAll || isRevealed || (revealAll && isMine))
      );
    }
    rows.push(actionRow);
  }

  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`gbl:mines:cashout:${game.id}`)
        .setLabel("Cash Out")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disableAll)
    )
  );

  return rows;
};

const createBlackjackButtons = (game, disableAll = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gbl:blackjack:hit:${game.id}`)
      .setLabel("Hit")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disableAll),
    new ButtonBuilder()
      .setCustomId(`gbl:blackjack:stand:${game.id}`)
      .setLabel("Stand")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disableAll),
    new ButtonBuilder()
      .setCustomId(`gbl:blackjack:double:${game.id}`)
      .setLabel("Double")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disableAll || game.doubledDown)
  );

const createHigherLowerButtons = (game, disableAll = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gbl:hl:higher:${game.id}`)
      .setLabel("Higher")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disableAll),
    new ButtonBuilder()
      .setCustomId(`gbl:hl:lower:${game.id}`)
      .setLabel("Lower")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disableAll)
  );

const createDuelButtons = (duelId, disabled = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gbl:duel:accept:${duelId}`)
      .setLabel("Accept")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`gbl:duel:decline:${duelId}`)
      .setLabel("Decline")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled)
  );

const createWipeButtons = (id, disabled = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gbl:wipe:confirm:${id}`)
      .setLabel("Confirm Wipe")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`gbl:wipe:cancel:${id}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled)
  );

const isAccountOldEnough = (user, minHours) => {
  if (!user || !user.createdTimestamp) return true;
  const ageMs = nowMs() - user.createdTimestamp;
  return ageMs >= minHours * 60 * 60 * 1000;
};

function createGamblingModule({
  ownerRoleId,
  sudoRoleIds,
  rulesThumbnailUrl,
  moderationLogChannelId,
  dataFile,
  defaultGamblingChannelId
}) {

  const resolveOwnerRoleId = () => (typeof ownerRoleId === "function" ? ownerRoleId() : ownerRoleId);
  const resolveSudoRoleIds = () => (typeof sudoRoleIds === "function" ? sudoRoleIds() : sudoRoleIds) || [];
  const hasAdminAccess = (interaction) =>
    [resolveOwnerRoleId(), ...resolveSudoRoleIds()].some((roleId) =>
      MEMBER_ROLE_HAS(interaction, roleId)
    );
  const baseDefaults = {
    channelId: defaultGamblingChannelId || DEFAULT_GAMBLING_CHANNEL_ID,
    logChannelId: moderationLogChannelId || null,
    ...DEFAULT_LIMITS
  };

  const db = new GamblingDatabase({
    filePath: path.resolve(dataFile || DEFAULT_DATA_FILE),
    createGuildDefaults: (guildId) => ({
      guildId,
      settings: {
        enabled: true,
        channelId: baseDefaults.channelId,
        logChannelId: baseDefaults.logChannelId,
        minBet: baseDefaults.minBet,
        maxBet: baseDefaults.maxBet,
        minTransfer: baseDefaults.minTransfer,
        maxTransfer: baseDefaults.maxTransfer,
        maxHistoryEntries: baseDefaults.maxHistoryEntries,
        minAccountAgeHoursForRiskyActions: baseDefaults.minAccountAgeHoursForRiskyActions,
        robTargetMinWallet: baseDefaults.robTargetMinWallet,
        cooldowns: clone(DEFAULT_COOLDOWNS_SECONDS),
        lockedGames: {}
      },
      profiles: {},
      transactions: [],
      createdAt: nowMs(),
      updatedAt: nowMs()
    }),
    createProfileDefaults
  });

  const activeBlackjack = new Map();
  const activeMines = new Map();
  const activeHigherLower = new Map();
  const activeDuels = new Map();
  const pendingWipes = new Map();

  const hasActiveSessionForUser = (store, userId, guildId, userKey = "userId") => {
    for (const session of store.values()) {
      if (!session || session.finished || session.resolved) continue;
      if (session.guildId !== guildId) continue;
      if (session[userKey] === userId) return true;
      if (session.challengerId === userId || session.targetId === userId) return true;
    }
    return false;
  };

  const commands = createGamblingCommands();

  const getAndNormalizeSettingsLocked = (guild) => {
    guild.settings = normalizeSettings(guild.settings, baseDefaults);
    return guild.settings;
  };

  const sendLogEmbed = async (guild, settings, embed) => {
    if (!guild || !settings?.logChannelId) return;
    const channel = await guild.channels.fetch(settings.logChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return;
    await channel.send(withBrandAssets({ embeds: [embed] })).catch(() => null);
  };

  const ensureProfileLocked = (guild, userId) => {
    const existing =
      guild.profiles[userId] || createProfileDefaults({ userId, guildId: guild.guildId });
    const profile = sanitizeProfile(existing, userId, guild.guildId);
    guild.profiles[userId] = profile;
    return profile;
  };

  const denyOutsideGamblingChannel = async (interaction, settings) => {
    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling Channel Only",
          description: `Gambling commands can only be used in <#${settings.channelId}>.`,
          color: COLOR_WARN,
          thumbnail: rulesThumbnailUrl
        })
      ],
      flags: MessageFlags.Ephemeral
    });
  };

  const denyNoAdmin = async (interaction) => {
    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Missing Permission",
          description: "You need the owner role to use this gambling admin command.",
          color: COLOR_ERROR,
          thumbnail: rulesThumbnailUrl
        })
      ],
      flags: MessageFlags.Ephemeral
    });
  };

  const denySystemDisabled = async (interaction) => {
    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling Disabled",
          description: "The gambling system is currently disabled by staff.",
          color: COLOR_WARN,
          thumbnail: rulesThumbnailUrl
        })
      ],
      flags: MessageFlags.Ephemeral
    });
  };

  const denyGameLocked = async (interaction, gameName) => {
    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Game Locked",
          description: `\`/${gameName}\` is currently locked by staff.`,
          color: COLOR_WARN,
          thumbnail: rulesThumbnailUrl
        })
      ],
      flags: MessageFlags.Ephemeral
    });
  };

  const assertAccess = async (
    interaction,
    { commandName, requireAdmin = false, gameName = null, allowWhenDisabled = false }
  ) => {
    if (!interaction.inGuild()) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Guild Only",
            description: "This command can only be used in a server.",
            color: COLOR_ERROR
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return { ok: false };
    }

    const settings = await db.readGuild(interaction.guildId, (guildClone) =>
      normalizeSettings(guildClone.settings, baseDefaults)
    );

    if (commandName !== "setchannelgambling" && interaction.channelId !== settings.channelId) {
      await denyOutsideGamblingChannel(interaction, settings);
      return { ok: false };
    }

    if (requireAdmin && !hasAdminAccess(interaction)) {
      await denyNoAdmin(interaction);
      return { ok: false };
    }

    if (!allowWhenDisabled && !requireAdmin && !settings.enabled) {
      await denySystemDisabled(interaction);
      return { ok: false };
    }

    if (!requireAdmin && gameName && settings.lockedGames[gameName]) {
      await denyGameLocked(interaction, gameName);
      return { ok: false };
    }

    return { ok: true, settings };
  };

  const applyBetValidation = ({ amount, profile, settings }) => {
    if (amount <= 0) return { ok: false, error: "Bet must be greater than zero." };
    if (amount < settings.minBet) {
      return { ok: false, error: `Minimum bet is ${formatCurrency(settings.minBet)}.` };
    }
    if (amount > settings.maxBet) {
      return { ok: false, error: `Maximum bet is ${formatCurrency(settings.maxBet)}.` };
    }
    if (amount > profile.wallet) {
      return { ok: false, error: "You do not have enough wallet balance for that bet." };
    }
    return { ok: true };
  };

  const createErrorReply = async (interaction, title, description) => {
    await interaction.reply({
      embeds: [
        createEmbed({
          title,
          description,
          color: COLOR_ERROR,
          thumbnail: rulesThumbnailUrl
        })
      ],
      flags: MessageFlags.Ephemeral
    });
  };

  const settleSimpleGame = async ({ interaction, gameName, betInput, resolver, title }) => {
    const access = await assertAccess(interaction, { commandName: gameName, gameName });
    if (!access.ok) return true;

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      clearExpiredEffects(profile);

      const amountParsed = amountInputToNumber(betInput, profile.wallet);
      if (!amountParsed.ok) return { error: amountParsed.error };
      const bet = amountParsed.amount;

      const validBet = applyBetValidation({ amount: bet, profile, settings });
      if (!validBet.ok) return { error: validBet.error };

      const cooldown = consumeCooldown(profile, settings, gameName);
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      profile.wallet -= bet;
      const gameResolution = resolver({ bet, profile, settings });
      const multiplierBoost = getGamblingMultiplier(profile);
      let payout = gameResolution.payout || 0;
      if (payout > bet) {
        payout = Math.floor(payout * multiplierBoost);
      }
      profile.wallet += payout;
      markGameOutcome(profile, { game: gameName, bet, payout });

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "game",
        action: gameName,
        amount: bet,
        payout,
        metadata: gameResolution.metadata || {}
      });

      return {
        settings,
        profile: clone(profile),
        bet,
        payout,
        gameResolution
      };
    });

    if (result.error) {
      await createErrorReply(interaction, `${title} Failed`, result.error);
      return true;
    }

    const profit = result.payout - result.bet;
    const status = profit > 0 ? "Win" : profit < 0 ? "Loss" : "Push";
    await interaction.reply({
      embeds: [
        createEmbed({
          title,
          color: profit > 0 ? COLOR_SUCCESS : profit < 0 ? COLOR_ERROR : COLOR_WARN,
          thumbnail: rulesThumbnailUrl,
          description:
            result.gameResolution.description ||
            `${interaction.user} played **${gameName}** and ${profit > 0 ? "won" : profit < 0 ? "lost" : "tied"}.`,
          fields: [
            { name: "Bet", value: formatCurrency(result.bet), inline: true },
            { name: "Payout", value: formatCurrency(result.payout), inline: true },
            {
              name: "Result",
              value: `${status} (${profit >= 0 ? "+" : "-"}${formatCurrency(Math.abs(profit))})`,
              inline: true
            },
            ...(result.gameResolution.fields || []),
            { name: "New Wallet", value: formatCurrency(result.profile.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const getEconomySummary = async (guildId, userId) => {
    return db.withGuildLock(guildId, async ({ guild }) => {
      getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, userId);
      clearExpiredEffects(profile);
      return {
        wallet: profile.wallet,
        bank: profile.bank,
        bankCapacity: profile.bankCapacity,
        netWorth: profile.wallet + profile.bank,
        wins: profile.wins,
        losses: profile.losses,
        gamesPlayed: profile.gamesPlayed,
        totalGambled: profile.totalGambled,
        totalWon: profile.totalWon,
        totalLost: profile.totalLost,
        biggestWin: profile.biggestWin,
        biggestLoss: profile.biggestLoss,
        streak: profile.streak,
        level: profile.level,
        xp: profile.xp,
        prestige: profile.prestige,
        reputation: profile.reputation,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
        effects: clone(profile.effects)
      };
    });
  };

  const handleGamblingHelp = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "gamblinghelp",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling & Economy Help",
          description: buildHelpText(PLAYER_HELP_CATEGORIES),
          color: COLOR_INFO,
          thumbnail: rulesThumbnailUrl,
          footer: "All gambling commands are restricted to the configured gambling channel."
        })
      ]
    });
    return true;
  };

  const handleGamblingAdminHelp = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "gamblingadminhelp",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling Admin Help",
          description: buildHelpText(ADMIN_HELP_CATEGORIES),
          color: COLOR_INFO,
          thumbnail: rulesThumbnailUrl,
          footer: "Owner-role only commands."
        })
      ]
    });
    return true;
  };

  const handleBalance = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "balance",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user") || interaction.user;
    const summary = await getEconomySummary(interaction.guildId, target.id);
    await interaction.reply({
      embeds: [
        createEmbed({
          title: `${target.username} • Balance`,
          color: COLOR_INFO,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: "Wallet", value: formatCurrency(summary.wallet), inline: true },
            {
              name: "Bank",
              value: `${formatCurrency(summary.bank)} / ${formatCurrency(summary.bankCapacity)}`,
              inline: true
            },
            { name: "Net Worth", value: formatCurrency(summary.netWorth), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleDeposit = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "deposit",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;
    const amountRaw = interaction.options.getString("amount", true);

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const parsed = amountInputToNumber(amountRaw, profile.wallet);
      if (!parsed.ok) return { error: parsed.error };

      const bankSpace = Math.max(0, profile.bankCapacity - profile.bank);
      const amount = clamp(parsed.amount, 0, Math.min(profile.wallet, bankSpace));
      if (amount <= 0) {
        return {
          error: bankSpace <= 0 ? "Your bank is full." : "You do not have enough wallet balance."
        };
      }

      profile.wallet -= amount;
      profile.bank += amount;
      profile.totalDeposited += amount;
      addXp(profile, Math.floor(amount / 150));

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "deposit",
        amount,
        walletAfter: profile.wallet,
        bankAfter: profile.bank,
        metadata: {}
      });

      return { amount, wallet: profile.wallet, bank: profile.bank };
    });

    if (result.error) {
      await createErrorReply(interaction, "Deposit Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Deposit Complete",
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          fields: [
            { name: "Deposited", value: formatCurrency(result.amount), inline: true },
            { name: "Wallet", value: formatCurrency(result.wallet), inline: true },
            { name: "Bank", value: formatCurrency(result.bank), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleWithdraw = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "withdraw",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;
    const amountRaw = interaction.options.getString("amount", true);

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const parsed = amountInputToNumber(amountRaw, profile.bank);
      if (!parsed.ok) return { error: parsed.error };

      const amount = clamp(parsed.amount, 0, profile.bank);
      if (amount <= 0) return { error: "You do not have enough bank balance." };

      profile.bank -= amount;
      profile.wallet += amount;
      profile.totalWithdrawn += amount;
      addXp(profile, Math.floor(amount / 200));

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "withdraw",
        amount,
        walletAfter: profile.wallet,
        bankAfter: profile.bank,
        metadata: {}
      });

      return { amount, wallet: profile.wallet, bank: profile.bank };
    });

    if (result.error) {
      await createErrorReply(interaction, "Withdraw Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Withdraw Complete",
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          fields: [
            { name: "Withdrawn", value: formatCurrency(result.amount), inline: true },
            { name: "Wallet", value: formatCurrency(result.wallet), inline: true },
            { name: "Bank", value: formatCurrency(result.bank), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handlePay = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "pay" });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    const amountRaw = interaction.options.getString("amount", true);

    if (target.bot) {
      await createErrorReply(interaction, "Transfer Blocked", "You cannot pay bot accounts.");
      return true;
    }
    if (target.id === interaction.user.id) {
      await createErrorReply(interaction, "Transfer Blocked", "You cannot pay yourself.");
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const sender = ensureProfileLocked(guild, interaction.user.id);
      const receiver = ensureProfileLocked(guild, target.id);

      if (!isAccountOldEnough(interaction.user, settings.minAccountAgeHoursForRiskyActions)) {
        return {
          error: `Your Discord account must be at least ${settings.minAccountAgeHoursForRiskyActions}h old to use /pay.`
        };
      }

      const cooldown = consumeCooldown(sender, settings, "pay");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      const parsed = amountInputToNumber(amountRaw, sender.wallet);
      if (!parsed.ok) return { error: parsed.error };

      const amount = parsed.amount;
      if (amount < settings.minTransfer) {
        return { error: `Minimum transfer is ${formatCurrency(settings.minTransfer)}.` };
      }
      if (amount > settings.maxTransfer) {
        return { error: `Maximum transfer is ${formatCurrency(settings.maxTransfer)}.` };
      }
      if (amount > sender.wallet) return { error: "Insufficient wallet balance." };

      sender.wallet -= amount;
      receiver.wallet += amount;
      sender.totalPaid += amount;
      receiver.totalReceived += amount;
      addXp(sender, Math.floor(amount / 150));

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "pay",
        amount,
        walletAfter: sender.wallet,
        metadata: { receiverWalletAfter: receiver.wallet }
      });

      return {
        amount,
        senderWallet: sender.wallet,
        receiverWallet: receiver.wallet
      };
    });

    if (result.error) {
      await createErrorReply(interaction, "Transfer Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Transfer Complete",
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          description: `${interaction.user} paid ${target} **${formatCurrency(result.amount)}**.`,
          fields: [
            { name: "Your Wallet", value: formatCurrency(result.senderWallet), inline: true },
            {
              name: `${target.username} Wallet`,
              value: formatCurrency(result.receiverWallet),
              inline: true
            }
          ]
        })
      ]
    });
    return true;
  };

  const handleTimedReward = async (interaction, commandName, baseValue) => {
    const access = await assertAccess(interaction, { commandName });
    if (!access.ok) return true;

    const flavor = {
      daily: "Daily streak secured.",
      weekly: "Weekly payout collected.",
      monthly: "Monthly reward successfully claimed."
    };

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);

      const cooldown = consumeCooldown(profile, settings, commandName);
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      const randomVariance = randomInt(-Math.floor(baseValue * 0.1), Math.floor(baseValue * 0.2));
      const amount = Math.max(
        1,
        Math.floor((baseValue + randomVariance) * getRewardMultiplier(profile))
      );
      profile.wallet += amount;
      profile.totalEarned += amount;
      addXp(profile, Math.floor(amount / 80));
      profile.rewards[`${commandName}LastClaim`] = nowMs();

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "reward",
        action: commandName,
        amount,
        walletAfter: profile.wallet,
        metadata: {}
      });

      return { amount, wallet: profile.wallet };
    });

    if (result.error) {
      await createErrorReply(interaction, `${commandName.toUpperCase()} Failed`, result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: `${commandName[0].toUpperCase()}${commandName.slice(1)} Reward`,
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          description: flavor[commandName],
          fields: [
            { name: "Reward", value: formatCurrency(result.amount), inline: true },
            { name: "New Wallet", value: formatCurrency(result.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleWork = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "work" });
    if (!access.ok) return true;

    const lines = [
      "You worked a full shift at the event desk.",
      "You handled sponsor requests smoothly.",
      "You stayed late helping setup and got paid.",
      "You completed staffing tasks for the event."
    ];

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const cooldown = consumeCooldown(profile, settings, "work");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      const base = randomInt(REWARD_VALUES.workMin, REWARD_VALUES.workMax);
      const amount = Math.floor(base * getRewardMultiplier(profile));
      profile.wallet += amount;
      profile.totalEarned += amount;
      addXp(profile, Math.floor(amount / 70));

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "work",
        amount,
        walletAfter: profile.wallet,
        metadata: {}
      });

      return { amount, wallet: profile.wallet, text: randomPick(lines) };
    });

    if (result.error) {
      await createErrorReply(interaction, "Work Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Work Complete",
          color: COLOR_SUCCESS,
          description: result.text,
          thumbnail: rulesThumbnailUrl,
          fields: [
            { name: "Earned", value: formatCurrency(result.amount), inline: true },
            { name: "New Wallet", value: formatCurrency(result.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleBeg = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "beg" });
    if (!access.ok) return true;

    const lines = [
      "A generous member dropped some coins.",
      "A sponsor gave you a tiny tip.",
      "You found loose change near the venue stairs.",
      "A mysterious donor helped your wallet."
    ];

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const cooldown = consumeCooldown(profile, settings, "beg");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      const base = randomInt(REWARD_VALUES.begMin, REWARD_VALUES.begMax);
      const amount = Math.floor(base * getRewardMultiplier(profile));
      profile.wallet += amount;
      profile.totalEarned += amount;
      addXp(profile, Math.floor(amount / 100));

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "beg",
        amount,
        walletAfter: profile.wallet,
        metadata: {}
      });

      return { amount, wallet: profile.wallet, text: randomPick(lines) };
    });

    if (result.error) {
      await createErrorReply(interaction, "Beg Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Beg Result",
          color: COLOR_SUCCESS,
          description: result.text,
          thumbnail: rulesThumbnailUrl,
          fields: [
            { name: "Received", value: formatCurrency(result.amount), inline: true },
            { name: "New Wallet", value: formatCurrency(result.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleCrime = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "crime" });
    if (!access.ok) return true;

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const cooldown = consumeCooldown(profile, settings, "crime");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      const success = Math.random() < 0.52;
      if (success) {
        const gain = Math.floor(randomInt(700, 2400) * getRewardMultiplier(profile));
        profile.wallet += gain;
        profile.totalEarned += gain;
        addXp(profile, Math.floor(gain / 80));
        appendTransaction(guild, settings, {
          guildId: interaction.guildId,
          userId: interaction.user.id,
          targetUserId: null,
          type: "crime",
          amount: gain,
          walletAfter: profile.wallet,
          metadata: { success: true }
        });
        return { success: true, amount: gain, wallet: profile.wallet };
      }

      const loss = Math.min(profile.wallet, randomInt(500, 1900));
      profile.wallet -= loss;
      profile.totalLost += loss;
      profile.reputation = clamp(profile.reputation - 1, -100_000, 100_000);
      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "crime",
        amount: loss,
        walletAfter: profile.wallet,
        metadata: { success: false }
      });
      return { success: false, amount: loss, wallet: profile.wallet };
    });

    if (result.error) {
      await createErrorReply(interaction, "Crime Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Crime Outcome",
          color: result.success ? COLOR_SUCCESS : COLOR_ERROR,
          description: result.success
            ? "You got away with it."
            : "You got caught and had to pay up.",
          thumbnail: rulesThumbnailUrl,
          fields: [
            {
              name: result.success ? "Stolen" : "Fine Paid",
              value: formatCurrency(result.amount),
              inline: true
            },
            { name: "New Wallet", value: formatCurrency(result.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleRob = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "rob" });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    if (target.bot) {
      await createErrorReply(interaction, "Rob Failed", "You cannot rob bots.");
      return true;
    }
    if (target.id === interaction.user.id) {
      await createErrorReply(interaction, "Rob Failed", "You cannot rob yourself.");
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const robber = ensureProfileLocked(guild, interaction.user.id);
      const victim = ensureProfileLocked(guild, target.id);

      if (!isAccountOldEnough(interaction.user, settings.minAccountAgeHoursForRiskyActions)) {
        return {
          error: `Your account must be at least ${settings.minAccountAgeHoursForRiskyActions}h old to use /rob.`
        };
      }

      const cooldown = consumeCooldown(robber, settings, "rob");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      if (victim.wallet < settings.robTargetMinWallet) {
        return { error: "Target wallet is too low to rob right now." };
      }

      clearExpiredEffects(robber);
      clearExpiredEffects(victim);

      if (victim.effects.shieldCharges > 0) {
        victim.effects.shieldCharges -= 1;
        const penalty = Math.min(robber.wallet, randomInt(250, 900));
        robber.wallet -= penalty;
        victim.wallet += penalty;
        robber.totalRobFail += 1;
        robber.totalLost += penalty;
        victim.totalReceived += penalty;

        appendTransaction(guild, settings, {
          guildId: interaction.guildId,
          userId: interaction.user.id,
          targetUserId: target.id,
          type: "rob",
          amount: penalty,
          walletAfter: robber.wallet,
          metadata: { success: false, blockedByShield: true }
        });

        return {
          success: false,
          blockedByShield: true,
          amount: penalty,
          robberWallet: robber.wallet,
          victimWallet: victim.wallet
        };
      }

      const baseChance = 0.35;
      const chance = clamp(baseChance + robber.effects.robberyBonus, 0.1, 0.75);
      const success = Math.random() < chance;
      if (success) {
        const steal = clamp(Math.floor(victim.wallet * (0.1 + Math.random() * 0.18)), 200, 120_000);
        const amount = Math.min(steal, victim.wallet);
        victim.wallet -= amount;
        robber.wallet += amount;
        robber.totalRobSuccess += 1;
        robber.totalEarned += amount;
        victim.totalLost += amount;
        addXp(robber, Math.floor(amount / 60));

        appendTransaction(guild, settings, {
          guildId: interaction.guildId,
          userId: interaction.user.id,
          targetUserId: target.id,
          type: "rob",
          amount,
          walletAfter: robber.wallet,
          metadata: { success: true, chance }
        });

        return {
          success: true,
          chance,
          amount,
          robberWallet: robber.wallet,
          victimWallet: victim.wallet
        };
      }

      const fine = Math.min(robber.wallet, randomInt(300, 1300));
      robber.wallet -= fine;
      victim.wallet += fine;
      robber.totalRobFail += 1;
      robber.totalLost += fine;
      victim.totalReceived += fine;

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "rob",
        amount: fine,
        walletAfter: robber.wallet,
        metadata: { success: false, chance }
      });

      return {
        success: false,
        blockedByShield: false,
        chance,
        amount: fine,
        robberWallet: robber.wallet,
        victimWallet: victim.wallet
      };
    });

    if (result.error) {
      await createErrorReply(interaction, "Rob Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Robbery Result",
          color: result.success ? COLOR_SUCCESS : COLOR_ERROR,
          description: result.success
            ? `You robbed <@${target.id}> successfully.`
            : result.blockedByShield
              ? `<@${target.id}> used a shield and blocked your robbery.`
              : `Robbery failed and you paid compensation.`,
          thumbnail: rulesThumbnailUrl,
          fields: [
            {
              name: result.success ? "Stolen" : "Penalty",
              value: formatCurrency(result.amount),
              inline: true
            },
            { name: "Your Wallet", value: formatCurrency(result.robberWallet), inline: true },
            {
              name: `${target.username} Wallet`,
              value: formatCurrency(result.victimWallet),
              inline: true
            },
            ...(typeof result.chance === "number"
              ? [{ name: "Success Chance", value: formatPercent(result.chance), inline: true }]
              : [])
          ]
        })
      ]
    });
    return true;
  };

  const handleInventory = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "inventory",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user") || interaction.user;
    const summary = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, target.id);
      clearExpiredEffects(profile);
      const lines = Object.entries(profile.items)
        .filter(([, amount]) => toSafeInt(amount, 0) > 0)
        .map(([itemId, amount]) => {
          const item = SHOP_ITEMS[itemId];
          return `${item ? item.name : itemId} ×${toSafeInt(amount, 0)}`;
        });
      return {
        lines,
        effects: clone(profile.effects)
      };
    });

    const effectLines = [];
    if (summary.effects.shieldCharges > 0)
      effectLines.push(`Shield charges: **${summary.effects.shieldCharges}**`);
    if (summary.effects.robberyBonus > 0)
      effectLines.push(`Robbery bonus: **${formatPercent(summary.effects.robberyBonus)}**`);
    if (summary.effects.luckyCharmUntil > nowMs()) {
      effectLines.push(
        `Lucky charm active until <t:${Math.floor(summary.effects.luckyCharmUntil / 1000)}:R>`
      );
    }
    if (summary.effects.rewardBoostUntil > nowMs()) {
      effectLines.push(
        `Reward booster active until <t:${Math.floor(summary.effects.rewardBoostUntil / 1000)}:R>`
      );
    }
    if (summary.effects.profileBadge) effectLines.push("Profile badge equipped");

    await interaction.reply({
      embeds: [
        createEmbed({
          title: `${target.username} • Inventory`,
          color: COLOR_INFO,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            {
              name: "Items",
              value: summary.lines.length ? summary.lines.join("\n").slice(0, 1024) : "No items.",
              inline: false
            },
            {
              name: "Active Effects",
              value: effectLines.length
                ? effectLines.join("\n").slice(0, 1024)
                : "No active effects.",
              inline: false
            }
          ]
        })
      ]
    });
    return true;
  };

  const handleShop = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "shop",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const lines = Object.values(SHOP_ITEMS).map(
      (item) =>
        `**${item.name}** (\`${item.id}\`) — ${formatCurrency(item.price)}\n${item.description}`
    );

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling Shop",
          color: COLOR_INFO,
          thumbnail: rulesThumbnailUrl,
          description: lines.join("\n\n").slice(0, 4000),
          footer: "Use /buy <item> [amount] to purchase."
        })
      ]
    });
    return true;
  };

  const handleBuy = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "buy" });
    if (!access.ok) return true;

    const itemId = interaction.options.getString("item", true);
    const amount = interaction.options.getInteger("amount") || 1;
    const item = SHOP_ITEMS[itemId];

    if (!item) {
      await createErrorReply(interaction, "Purchase Failed", "Unknown item.");
      return true;
    }

    if (!item.stackable && amount > 1) {
      await createErrorReply(
        interaction,
        "Purchase Failed",
        "This item is non-stackable and can only be bought once per purchase."
      );
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const cost = item.price * amount;
      if (cost > profile.wallet) return { error: "Insufficient wallet balance." };

      if (!item.stackable && getItemAmount(profile, itemId) > 0) {
        return { error: "You already own this non-stackable item." };
      }

      profile.wallet -= cost;
      incrementItem(profile, itemId, amount);
      addXp(profile, Math.floor(cost / 120));

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "shop-buy",
        amount: cost,
        walletAfter: profile.wallet,
        metadata: { itemId, quantity: amount }
      });

      return { cost, wallet: profile.wallet, totalOwned: getItemAmount(profile, itemId) };
    });

    if (result.error) {
      await createErrorReply(interaction, "Purchase Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Purchase Complete",
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          fields: [
            { name: "Item", value: item.name, inline: true },
            { name: "Quantity", value: `${amount}`, inline: true },
            { name: "Cost", value: formatCurrency(result.cost), inline: true },
            { name: "Owned", value: `${result.totalOwned}`, inline: true },
            { name: "New Wallet", value: formatCurrency(result.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleUseItem = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "use" });
    if (!access.ok) return true;

    const itemId = interaction.options.getString("item", true);
    const item = SHOP_ITEMS[itemId];
    if (!item || !item.usable) {
      await createErrorReply(interaction, "Use Failed", "This item cannot be used.");
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      clearExpiredEffects(profile);

      if (getItemAmount(profile, itemId) <= 0) {
        return { error: "You do not own this item." };
      }

      if (!decrementItem(profile, itemId, 1)) {
        return { error: "You do not own enough of this item." };
      }

      let description = "Item used.";
      if (itemId === "banknote") {
        profile.bankCapacity += 5000;
        description = "Bank capacity increased by 5,000.";
      } else if (itemId === "lucky_charm") {
        profile.effects.luckyCharmUntil =
          Math.max(profile.effects.luckyCharmUntil, nowMs()) + 30 * 60 * 1000;
        description = "Lucky charm activated for 30 minutes (+8% gambling payout).";
      } else if (itemId === "shield") {
        profile.effects.shieldCharges += 1;
        description = "Added 1 shield charge.";
      } else if (itemId === "robbery_gloves") {
        profile.effects.robberyBonus = clamp(profile.effects.robberyBonus + 0.05, 0, 0.25);
        description = `Robbery bonus increased to ${formatPercent(profile.effects.robberyBonus)}.`;
      } else if (itemId === "reward_booster") {
        profile.effects.rewardBoostUntil =
          Math.max(profile.effects.rewardBoostUntil, nowMs()) + 45 * 60 * 1000;
        description = "Reward booster activated for 45 minutes (+20% non-casino earnings).";
      } else if (itemId === "profile_badge") {
        profile.effects.profileBadge = true;
        description = "Profile badge equipped.";
      } else if (itemId === "mystery_box") {
        const outcome = randomInt(-800, 5000);
        if (outcome >= 0) {
          profile.wallet += outcome;
          profile.totalEarned += outcome;
          description = `Mystery box opened: you received ${formatCurrency(outcome)}.`;
        } else {
          const loss = Math.min(profile.wallet, Math.abs(outcome));
          profile.wallet -= loss;
          profile.totalLost += loss;
          description = `Mystery box backfired: you lost ${formatCurrency(loss)}.`;
        }
      }

      addXp(profile, 40);

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: null,
        type: "item-use",
        amount: 0,
        walletAfter: profile.wallet,
        metadata: { itemId }
      });

      return {
        description,
        wallet: profile.wallet,
        itemLeft: getItemAmount(profile, itemId),
        effects: clone(profile.effects)
      };
    });

    if (result.error) {
      await createErrorReply(interaction, "Use Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Item Used",
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          description: result.description,
          fields: [
            { name: "Item", value: item.name, inline: true },
            { name: "Remaining", value: `${result.itemLeft}`, inline: true },
            { name: "Wallet", value: formatCurrency(result.wallet), inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleGiveItem = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "giveitem" });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    const itemId = interaction.options.getString("item", true);
    const amount = interaction.options.getInteger("amount") || 1;
    const item = SHOP_ITEMS[itemId];

    if (!item) {
      await createErrorReply(interaction, "Transfer Failed", "Unknown item.");
      return true;
    }
    if (target.bot) {
      await createErrorReply(interaction, "Transfer Failed", "You cannot transfer items to bots.");
      return true;
    }
    if (target.id === interaction.user.id) {
      await createErrorReply(
        interaction,
        "Transfer Failed",
        "You cannot transfer items to yourself."
      );
      return true;
    }
    if (!item.stackable && amount > 1) {
      await createErrorReply(interaction, "Transfer Failed", "This item is non-stackable.");
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const sender = ensureProfileLocked(guild, interaction.user.id);
      const receiver = ensureProfileLocked(guild, target.id);

      if (getItemAmount(sender, itemId) < amount) {
        return { error: "You do not own enough of that item." };
      }

      if (!item.stackable && getItemAmount(receiver, itemId) > 0) {
        return { error: "Target already owns this non-stackable item." };
      }

      decrementItem(sender, itemId, amount);
      incrementItem(receiver, itemId, amount);
      addXp(sender, 25);

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "item-transfer",
        amount,
        metadata: { itemId }
      });

      return {
        senderLeft: getItemAmount(sender, itemId),
        receiverNow: getItemAmount(receiver, itemId)
      };
    });

    if (result.error) {
      await createErrorReply(interaction, "Transfer Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Item Transfer Complete",
          color: COLOR_SUCCESS,
          thumbnail: rulesThumbnailUrl,
          description: `${interaction.user} gave **${item.name} ×${amount}** to ${target}.`,
          fields: [
            { name: "You Now Have", value: `${result.senderLeft}`, inline: true },
            { name: `${target.username} Now Has`, value: `${result.receiverNow}`, inline: true }
          ]
        })
      ]
    });
    return true;
  };

  const handleEconomyLeaderboardType = async (interaction, typeInput) => {
    const access = await assertAccess(interaction, {
      commandName: "leaderboard",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const type = String(typeInput || "networth").toLowerCase();
    const keyMap = {
      wallet: (profile) => profile.wallet,
      bank: (profile) => profile.bank,
      networth: (profile) => profile.wallet + profile.bank,
      wins: (profile) => profile.wins,
      losses: (profile) => profile.losses,
      totalgambled: (profile) => profile.totalGambled,
      totalwon: (profile) => profile.totalWon,
      totallost: (profile) => profile.totalLost
    };
    const getter = keyMap[type];
    if (!getter) {
      await createErrorReply(
        interaction,
        "Leaderboard Failed",
        "Unsupported leaderboard type. Try: wallet, bank, networth, wins, losses, totalgambled, totalwon, totallost."
      );
      return true;
    }

    const rows = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      getAndNormalizeSettingsLocked(guild);
      const values = Object.values(guild.profiles || {})
        .map((raw) => sanitizeProfile(raw, raw.userId, interaction.guildId))
        .sort((a, b) => getter(b) - getter(a))
        .slice(0, 10)
        .map((profile, index) => ({
          rank: index + 1,
          userId: profile.userId,
          value: getter(profile)
        }));
      return values;
    });

    const body = rows.length
      ? rows
          .map(
            (row) =>
              `**${row.rank}.** <@${row.userId}> — ${
                type === "wins" || type === "losses" ? row.value : formatCurrency(row.value)
              }`
          )
          .join("\n")
      : "No economy data yet.";

    await interaction.reply({
      embeds: [
        createEmbed({
          title: `Economy Leaderboard • ${type}`,
          color: COLOR_INFO,
          thumbnail: rulesThumbnailUrl,
          description: body
        })
      ]
    });
    return true;
  };

  const handleEconomyProfileOnly = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "profile",
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user") || interaction.user;
    const summary = await getEconomySummary(interaction.guildId, target.id);

    const effectLines = [];
    if (summary.effects.profileBadge) effectLines.push("Profile Badge Equipped");
    if (summary.effects.shieldCharges > 0)
      effectLines.push(`Shield Charges: ${summary.effects.shieldCharges}`);
    if (summary.effects.robberyBonus > 0)
      effectLines.push(`Robbery Bonus: ${formatPercent(summary.effects.robberyBonus)}`);
    if (summary.effects.luckyCharmUntil > nowMs()) {
      effectLines.push(`Lucky Charm: <t:${Math.floor(summary.effects.luckyCharmUntil / 1000)}:R>`);
    }
    if (summary.effects.rewardBoostUntil > nowMs()) {
      effectLines.push(
        `Reward Boost: <t:${Math.floor(summary.effects.rewardBoostUntil / 1000)}:R>`
      );
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: `${target.username} • Economy Profile`,
          color: COLOR_INFO,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: "Wallet", value: formatCurrency(summary.wallet), inline: true },
            { name: "Bank", value: formatCurrency(summary.bank), inline: true },
            { name: "Net Worth", value: formatCurrency(summary.netWorth), inline: true },
            { name: "Wins/Losses", value: `${summary.wins}/${summary.losses}`, inline: true },
            { name: "Games Played", value: `${summary.gamesPlayed}`, inline: true },
            { name: "Streak", value: `${summary.streak}`, inline: true },
            { name: "Total Gambled", value: formatCurrency(summary.totalGambled), inline: true },
            { name: "Total Won", value: formatCurrency(summary.totalWon), inline: true },
            { name: "Total Lost", value: formatCurrency(summary.totalLost), inline: true },
            { name: "Biggest Win", value: formatCurrency(summary.biggestWin), inline: true },
            { name: "Biggest Loss", value: formatCurrency(summary.biggestLoss), inline: true },
            { name: "Level / XP", value: `${summary.level} / ${summary.xp}`, inline: true },
            { name: "Prestige", value: `${summary.prestige}`, inline: true },
            { name: "Reputation", value: `${summary.reputation}`, inline: true },
            {
              name: "Effects",
              value: effectLines.length
                ? effectLines.join("\n").slice(0, 1024)
                : "No active effects.",
              inline: false
            }
          ]
        })
      ]
    });
    return true;
  };

  const handleCoinflipBet = async (interaction) => {
    const betInput = interaction.options.getString("bet");
    if (!betInput) return false;

    const choice = String(interaction.options.getString("guess") || "").toLowerCase();
    if (!["heads", "tails"].includes(choice)) {
      await createErrorReply(
        interaction,
        "Coinflip Failed",
        "Provide `heads` or `tails` when betting."
      );
      return true;
    }

    return settleSimpleGame({
      interaction,
      gameName: "coinflip",
      betInput,
      title: "Coinflip Bet",
      resolver: ({ bet }) => {
        const result = Math.random() < 0.5 ? "heads" : "tails";
        const won = result === choice;
        return {
          payout: won ? bet * 2 : 0,
          description: `You chose **${choice}**. The coin landed on **${result}**.`,
          fields: [
            { name: "Choice", value: choice, inline: true },
            { name: "Result", value: result, inline: true }
          ],
          metadata: { choice, result, won }
        };
      }
    });
  };

  const handleDice = async (interaction) =>
    settleSimpleGame({
      interaction,
      gameName: "dice",
      betInput: interaction.options.getString("bet", true),
      title: "Dice Bet",
      resolver: ({ bet }) => {
        const prediction = interaction.options.getInteger("prediction");
        const roll = randomInt(1, 6);
        if (prediction) {
          const won = prediction === roll;
          return {
            payout: won ? bet * 5 : 0,
            description: `You predicted **${prediction}**. Dice rolled **${roll}**.`,
            fields: [
              { name: "Prediction", value: `${prediction}`, inline: true },
              { name: "Rolled", value: `${roll}`, inline: true }
            ],
            metadata: { prediction, roll, won }
          };
        }
        const won = roll >= 4;
        return {
          payout: won ? Math.floor(bet * 1.8) : 0,
          description: `Dice rolled **${roll}**. You win on 4, 5, 6.`,
          fields: [{ name: "Rolled", value: `${roll}`, inline: true }],
          metadata: { roll, won }
        };
      }
    });

  const handleSlots = async (interaction) =>
    settleSimpleGame({
      interaction,
      gameName: "slots",
      betInput: interaction.options.getString("bet", true),
      title: "Slots",
      resolver: ({ bet }) => {
        const symbols = [
          { icon: "🍒", weight: 28, triple: 3 },
          { icon: "🍋", weight: 24, triple: 4 },
          { icon: "🍀", weight: 19, triple: 6 },
          { icon: "7️⃣", weight: 12, triple: 10 },
          { icon: "💎", weight: 7, triple: 18 }
        ];
        const reel = () => weightedPick(symbols);
        const a = reel();
        const b = reel();
        const c = reel();
        const line = `${a.icon} | ${b.icon} | ${c.icon}`;
        let multiplier = 0;
        if (a.icon === b.icon && b.icon === c.icon) {
          multiplier = a.triple;
        } else if (a.icon === b.icon || b.icon === c.icon || a.icon === c.icon) {
          multiplier = 1.6;
        }
        const payout = Math.floor(bet * multiplier);
        return {
          payout,
          description: `**${line}**`,
          fields: [{ name: "Multiplier", value: `${multiplier}x`, inline: true }],
          metadata: { line, multiplier }
        };
      }
    });

  const handleRoulette = async (interaction) => {
    const betInput = interaction.options.getString("bet", true);
    const parsedChoice = parseRouletteChoice(
      interaction.options.getString("choice", true),
      interaction.options.getInteger("number")
    );
    if (!parsedChoice.ok) {
      await createErrorReply(interaction, "Roulette Failed", parsedChoice.error);
      return true;
    }

    return settleSimpleGame({
      interaction,
      gameName: "roulette",
      betInput,
      title: "Roulette",
      resolver: ({ bet }) => {
        const rolled = randomInt(0, 36);
        const payoutMultiplier = determineRoulettePayoutMultiplier(parsedChoice, rolled);
        const payout = Math.floor(bet * payoutMultiplier);
        return {
          payout,
          description: `Roulette landed on **${rolled} (${rouletteColor(rolled)})**.`,
          fields: [
            {
              name: "Your Bet",
              value:
                parsedChoice.type === "number"
                  ? `Number ${parsedChoice.number}`
                  : parsedChoice.type,
              inline: true
            },
            { name: "Multiplier", value: `${payoutMultiplier}x`, inline: true }
          ],
          metadata: { rolled, choice: parsedChoice, payoutMultiplier }
        };
      }
    });
  };

  const handleRpsBet = async (interaction) => {
    const playerChoice = interaction.options.getString("choice", true);
    const beats = { rock: "scissors", paper: "rock", scissors: "paper" };
    return settleSimpleGame({
      interaction,
      gameName: "rpsbet",
      betInput: interaction.options.getString("bet", true),
      title: "RPS Bet",
      resolver: ({ bet }) => {
        const botChoice = randomPick(["rock", "paper", "scissors"]);
        let payout = 0;
        if (playerChoice === botChoice) payout = bet;
        else if (beats[playerChoice] === botChoice) payout = bet * 2;
        return {
          payout,
          description: `You: **${playerChoice}**\nBot: **${botChoice}**`,
          metadata: { playerChoice, botChoice }
        };
      }
    });
  };

  const handleCrash = async (interaction) => {
    const inputTarget = interaction.options.getNumber("cashout_target");
    return settleSimpleGame({
      interaction,
      gameName: "crash",
      betInput: interaction.options.getString("bet", true),
      title: "Crash",
      resolver: ({ bet }) => {
        const roll = Math.random();
        const bust = Number(clamp((1 / (1 - roll)) * 0.95, 1.01, 10).toFixed(2));
        const target = inputTarget || Number((1.4 + Math.random() * 1.7).toFixed(2));
        const won = target < bust;
        const payout = won ? Math.floor(bet * target * 0.99) : 0;
        return {
          payout,
          description: `Bust multiplier: **${bust}x**\nYour cashout: **${target}x**`,
          fields: [
            {
              name: "Outcome",
              value: won ? "Cashed out in time" : "Crashed before cashout",
              inline: true
            }
          ],
          metadata: { bust, target, won }
        };
      }
    });
  };

  const handlePoker = async (interaction) =>
    settleSimpleGame({
      interaction,
      gameName: "poker",
      betInput: interaction.options.getString("bet", true),
      title: "Poker",
      resolver: ({ bet }) => {
        const deck = buildDeck();
        const hand = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];
        const handResult = pokerHandResult(hand);
        const payout = Math.floor(bet * handResult.multiplier);
        return {
          payout,
          description: hand.map(cardLabel).join(" "),
          fields: [
            { name: "Hand", value: handResult.name, inline: true },
            { name: "Multiplier", value: `${handResult.multiplier}x`, inline: true }
          ],
          metadata: { hand: hand.map(cardLabel), handName: handResult.name }
        };
      }
    });

  const handleWheel = async (interaction) =>
    settleSimpleGame({
      interaction,
      gameName: "wheel",
      betInput: interaction.options.getString("bet", true),
      title: "Wheel Spin",
      resolver: ({ bet }) => {
        const wheel = [
          { label: "0x", multiplier: 0, weight: 34 },
          { label: "1.2x", multiplier: 1.2, weight: 23 },
          { label: "1.5x", multiplier: 1.5, weight: 18 },
          { label: "2x", multiplier: 2, weight: 13 },
          { label: "3x", multiplier: 3, weight: 8 },
          { label: "5x", multiplier: 5, weight: 4 }
        ];
        const outcome = weightedPick(wheel);
        return {
          payout: Math.floor(bet * outcome.multiplier),
          description: `Wheel stopped on **${outcome.label}**.`,
          fields: [{ name: "Multiplier", value: `${outcome.multiplier}x`, inline: true }],
          metadata: { outcome: outcome.label }
        };
      }
    });

  const handleGuessNumber = async (interaction) => {
    const guessed = interaction.options.getInteger("number", true);
    return settleSimpleGame({
      interaction,
      gameName: "guessnumber",
      betInput: interaction.options.getString("bet", true),
      title: "Guess Number",
      resolver: ({ bet }) => {
        const actual = randomInt(1, 10);
        let payout = 0;
        if (guessed === actual) payout = bet * 8;
        else if (Math.abs(guessed - actual) === 1) payout = Math.floor(bet * 1.4);
        return {
          payout,
          description: `You guessed **${guessed}**. Number was **${actual}**.`,
          metadata: { guessed, actual }
        };
      }
    });
  };

  const handleDoubleOrNothing = async (interaction) =>
    settleSimpleGame({
      interaction,
      gameName: "doubleornothing",
      betInput: interaction.options.getString("bet", true),
      title: "Double Or Nothing",
      resolver: ({ bet }) => {
        const won = Math.random() < 0.5;
        return {
          payout: won ? bet * 2 : 0,
          description: won ? "You doubled your bet." : "You lost the flip.",
          metadata: { won }
        };
      }
    });

  const createBlackjackEmbed = (game, hideDealer = true, footerText = null) => {
    const playerValue = blackjackValue(game.playerHand).total;
    const dealerCards = hideDealer
      ? `${cardLabel(game.dealerHand[0])} ??`
      : game.dealerHand.map(cardLabel).join(" ");
    const dealerValue = hideDealer ? "?" : `${blackjackValue(game.dealerHand).total}`;

    return createEmbed({
      title: "Blackjack",
      color: COLOR_INFO,
      thumbnail: rulesThumbnailUrl,
      description: `<@${game.userId}> vs Dealer`,
      fields: [
        { name: "Bet", value: formatCurrency(game.betTotal), inline: true },
        {
          name: "Player Hand",
          value: `${game.playerHand.map(cardLabel).join(" ")} (${playerValue})`,
          inline: false
        },
        { name: "Dealer Hand", value: `${dealerCards} (${dealerValue})`, inline: false }
      ],
      footer: footerText
    });
  };

  const finalizeBlackjack = async (gameId, reason = "stand") => {
    const game = activeBlackjack.get(gameId);
    if (!game || game.finished) return;
    game.finished = true;
    clearTimeout(game.timeout);

    const outcome = await db.withGuildLock(game.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, game.userId);

      let playerState = blackjackValue(game.playerHand);
      let dealerState = blackjackValue(game.dealerHand);

      if (!playerState.isBust) {
        while (dealerState.total < 17) {
          game.dealerHand.push(game.deck.pop());
          dealerState = blackjackValue(game.dealerHand);
        }
      }

      let payout = 0;
      let status = "push";
      if (playerState.isBust) {
        payout = 0;
        status = "lose";
      } else if (dealerState.isBust) {
        payout = game.betTotal * 2;
        status = "win";
      } else if (playerState.total > dealerState.total) {
        payout = game.betTotal * 2;
        status = "win";
      } else if (playerState.total < dealerState.total) {
        payout = 0;
        status = "lose";
      } else {
        payout = game.betTotal;
        status = "push";
      }

      if (status === "win") {
        payout = Math.floor(payout * getGamblingMultiplier(profile));
      }

      profile.wallet += payout;
      markGameOutcome(profile, { game: "blackjack", bet: game.betTotal, payout });

      appendTransaction(guild, settings, {
        guildId: game.guildId,
        userId: game.userId,
        targetUserId: null,
        type: "game",
        action: "blackjack",
        amount: game.betTotal,
        payout,
        metadata: {
          reason,
          player: game.playerHand.map(cardLabel),
          dealer: game.dealerHand.map(cardLabel),
          status
        }
      });

      return {
        status,
        payout,
        wallet: profile.wallet,
        playerValue: playerState.total,
        dealerValue: dealerState.total
      };
    });

    const message = await game.channel.messages.fetch(game.messageId).catch(() => null);
    if (message) {
      const resultText =
        outcome.status === "win" ? "You won." : outcome.status === "lose" ? "You lost." : "Push.";
      await message
        .edit(
          withBrandAssets(
            {
              embeds: [
                createBlackjackEmbed(
                  game,
                  false,
                  `${resultText} Payout: ${formatCurrency(outcome.payout)} | Wallet: ${formatCurrency(
                    outcome.wallet
                  )}`
                )
              ],
              components: [createBlackjackButtons(game, true)]
            },
            message
          )
        )
        .catch(() => null);
    }
    activeBlackjack.delete(gameId);
  };

  const handleBlackjack = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "blackjack",
      gameName: "blackjack"
    });
    if (!access.ok) return true;
    if (hasActiveSessionForUser(activeBlackjack, interaction.user.id, interaction.guildId)) {
      await createErrorReply(
        interaction,
        "Blackjack Failed",
        "Finish your current blackjack game before starting a new one."
      );
      return true;
    }
    const betInput = interaction.options.getString("bet", true);

    const created = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      clearExpiredEffects(profile);

      const parsed = amountInputToNumber(betInput, profile.wallet);
      if (!parsed.ok) return { error: parsed.error };
      const bet = parsed.amount;

      const valid = applyBetValidation({ amount: bet, profile, settings });
      if (!valid.ok) return { error: valid.error };

      const cooldown = consumeCooldown(profile, settings, "blackjack");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      profile.wallet -= bet;
      const deck = buildDeck();
      const gameId = crypto.randomUUID();
      const game = {
        id: gameId,
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        bet: bet,
        betTotal: bet,
        doubledDown: false,
        playerHand: [deck.pop(), deck.pop()],
        dealerHand: [deck.pop(), deck.pop()],
        deck,
        finished: false,
        messageId: null,
        channel: interaction.channel
      };

      return {
        game,
        wallet: profile.wallet
      };
    });

    if (created.error) {
      await createErrorReply(interaction, "Blackjack Failed", created.error);
      return true;
    }

    const game = created.game;
    activeBlackjack.set(game.id, game);

    const playerState = blackjackValue(game.playerHand);
    const dealerState = blackjackValue(game.dealerHand);
    if (playerState.isBlackjack || dealerState.isBlackjack) {
      await finalizeBlackjack(game.id, "natural");
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Blackjack",
            color: COLOR_INFO,
            description: "Natural blackjack check resolved instantly."
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    const sent = await interaction.reply({
      embeds: [createBlackjackEmbed(game, true)],
      components: [createBlackjackButtons(game)],
      withResponse: true
    });
    game.messageId = sent.resource.message.id;
    game.timeout = setTimeout(() => finalizeBlackjack(game.id, "timeout"), 90_000);
    return true;
  };

  const handleMines = async (interaction) => {
    const access = await assertAccess(interaction, { commandName: "mines", gameName: "mines" });
    if (!access.ok) return true;
    if (hasActiveSessionForUser(activeMines, interaction.user.id, interaction.guildId)) {
      await createErrorReply(
        interaction,
        "Mines Failed",
        "Finish your current mines game before starting a new one."
      );
      return true;
    }

    const betInput = interaction.options.getString("bet", true);
    const mineCount = interaction.options.getInteger("mines_count") || 3;

    const created = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      clearExpiredEffects(profile);

      const parsed = amountInputToNumber(betInput, profile.wallet);
      if (!parsed.ok) return { error: parsed.error };
      const bet = parsed.amount;
      const valid = applyBetValidation({ amount: bet, profile, settings });
      if (!valid.ok) return { error: valid.error };

      const cooldown = consumeCooldown(profile, settings, "mines");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      profile.wallet -= bet;

      const cells = [...Array(9).keys()];
      for (let i = cells.length - 1; i > 0; i -= 1) {
        const j = randomInt(0, i);
        [cells[i], cells[j]] = [cells[j], cells[i]];
      }
      const mines = new Set(cells.slice(0, mineCount));

      const game = {
        id: crypto.randomUUID(),
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        bet,
        minesCount: mineCount,
        mines,
        revealed: new Set(),
        finished: false,
        channel: interaction.channel,
        messageId: null
      };
      return { game };
    });

    if (created.error) {
      await createErrorReply(interaction, "Mines Failed", created.error);
      return true;
    }

    const game = created.game;
    activeMines.set(game.id, game);

    const sent = await interaction.reply({
      embeds: [
        createEmbed({
          title: "Mines",
          color: COLOR_INFO,
          thumbnail: rulesThumbnailUrl,
          description: `Pick safe tiles and cash out before hitting a mine.`,
          fields: [
            { name: "Bet", value: formatCurrency(game.bet), inline: true },
            { name: "Mines", value: `${game.minesCount}`, inline: true },
            { name: "Current Multiplier", value: "1.00x", inline: true }
          ]
        })
      ],
      components: createMinesButtons(game),
      withResponse: true
    });

    game.messageId = sent.resource.message.id;
    game.timeout = setTimeout(async () => {
      const current = activeMines.get(game.id);
      if (!current || current.finished) return;
      current.finished = true;

      const payout = await db.withGuildLock(current.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const profile = ensureProfileLocked(guild, current.userId);
        let finalPayout = 0;
        if (current.revealed.size > 0) {
          finalPayout = Math.floor(
            current.bet * minesMultiplier(current.minesCount, current.revealed.size)
          );
          finalPayout = Math.floor(finalPayout * getGamblingMultiplier(profile));
          profile.wallet += finalPayout;
        } else {
          finalPayout = current.bet;
          profile.wallet += finalPayout;
        }
        markGameOutcome(profile, { game: "mines", bet: current.bet, payout: finalPayout });
        appendTransaction(guild, settings, {
          guildId: current.guildId,
          userId: current.userId,
          targetUserId: null,
          type: "game",
          action: "mines",
          amount: current.bet,
          payout: finalPayout,
          metadata: { timeout: true, revealed: current.revealed.size }
        });
        return { payout: finalPayout, wallet: profile.wallet };
      });

      const message = await current.channel.messages.fetch(current.messageId).catch(() => null);
      if (message) {
        await message
          .edit(
            withBrandAssets(
              {
                embeds: [
                  createEmbed({
                    title: "Mines",
                    color: COLOR_WARN,
                    description: "Game timed out and was auto-settled.",
                    fields: [
                      { name: "Revealed Tiles", value: `${current.revealed.size}`, inline: true },
                      { name: "Payout", value: formatCurrency(payout.payout), inline: true },
                      { name: "Wallet", value: formatCurrency(payout.wallet), inline: true }
                    ]
                  })
                ],
                components: createMinesButtons(current, true, true)
              },
              message
            )
          )
          .catch(() => null);
      }
      activeMines.delete(game.id);
    }, 120_000);

    return true;
  };

  const handleHigherLower = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "higherlower",
      gameName: "higherlower"
    });
    if (!access.ok) return true;
    if (hasActiveSessionForUser(activeHigherLower, interaction.user.id, interaction.guildId)) {
      await createErrorReply(
        interaction,
        "HigherLower Failed",
        "Finish your current higher/lower game before starting a new one."
      );
      return true;
    }
    const betInput = interaction.options.getString("bet", true);

    const created = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, interaction.user.id);
      const parsed = amountInputToNumber(betInput, profile.wallet);
      if (!parsed.ok) return { error: parsed.error };
      const bet = parsed.amount;
      const valid = applyBetValidation({ amount: bet, profile, settings });
      if (!valid.ok) return { error: valid.error };
      const cooldown = consumeCooldown(profile, settings, "higherlower");
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      profile.wallet -= bet;
      const game = {
        id: crypto.randomUUID(),
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        bet,
        first: randomInt(1, 13),
        finished: false,
        messageId: null,
        channel: interaction.channel
      };
      return { game };
    });

    if (created.error) {
      await createErrorReply(interaction, "HigherLower Failed", created.error);
      return true;
    }

    const game = created.game;
    activeHigherLower.set(game.id, game);
    const sent = await interaction.reply({
      embeds: [
        createEmbed({
          title: "Higher or Lower",
          color: COLOR_INFO,
          description: `First card value: **${game.first}**`,
          fields: [
            { name: "Bet", value: formatCurrency(game.bet), inline: true },
            { name: "Pick", value: "Higher or Lower", inline: true }
          ]
        })
      ],
      components: [createHigherLowerButtons(game)],
      withResponse: true
    });
    game.messageId = sent.resource.message.id;
    game.timeout = setTimeout(async () => {
      const current = activeHigherLower.get(game.id);
      if (!current || current.finished) return;
      current.finished = true;
      const settled = await db.withGuildLock(current.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const profile = ensureProfileLocked(guild, current.userId);
        profile.wallet += current.bet;
        markGameOutcome(profile, { game: "higherlower", bet: current.bet, payout: current.bet });
        appendTransaction(guild, settings, {
          guildId: current.guildId,
          userId: current.userId,
          targetUserId: null,
          type: "game",
          action: "higherlower",
          amount: current.bet,
          payout: current.bet,
          metadata: { timeout: true }
        });
        return { wallet: profile.wallet };
      });
      const message = await current.channel.messages.fetch(current.messageId).catch(() => null);
      if (message) {
        await message
          .edit(
            withBrandAssets(
              {
                embeds: [
                  createEmbed({
                    title: "Higher or Lower",
                    color: COLOR_WARN,
                    description: "Timed out. Bet refunded.",
                    fields: [
                      { name: "Wallet", value: formatCurrency(settled.wallet), inline: true }
                    ]
                  })
                ],
                components: [createHigherLowerButtons(current, true)]
              },
              message
            )
          )
          .catch(() => null);
      }
      activeHigherLower.delete(current.id);
    }, 75_000);
    return true;
  };

  const createDuelChallenge = async (interaction, duelType) => {
    const commandName = duelType;
    const access = await assertAccess(interaction, { commandName, gameName: duelType });
    if (!access.ok) return true;
    if (hasActiveSessionForUser(activeDuels, interaction.user.id, interaction.guildId)) {
      await createErrorReply(
        interaction,
        "Duel Failed",
        "You are already in an active duel request or duel."
      );
      return true;
    }

    const target = interaction.options.getUser("user", true);
    const betInput = interaction.options.getString("bet", true);
    const coinSide =
      duelType === "coinflipduel" ? interaction.options.getString("choice", true) : null;

    if (target.bot) {
      await createErrorReply(interaction, "Duel Failed", "You cannot duel a bot.");
      return true;
    }
    if (target.id === interaction.user.id) {
      await createErrorReply(interaction, "Duel Failed", "You cannot duel yourself.");
      return true;
    }
    if (hasActiveSessionForUser(activeDuels, target.id, interaction.guildId)) {
      await createErrorReply(
        interaction,
        "Duel Failed",
        "That user is already in an active duel request or duel."
      );
      return true;
    }

    const created = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const challenger = ensureProfileLocked(guild, interaction.user.id);
      ensureProfileLocked(guild, target.id);

      const parsed = amountInputToNumber(betInput, challenger.wallet);
      if (!parsed.ok) return { error: parsed.error };
      const bet = parsed.amount;

      const valid = applyBetValidation({ amount: bet, profile: challenger, settings });
      if (!valid.ok) return { error: valid.error };

      const cooldown = consumeCooldown(challenger, settings, duelType);
      if (!cooldown.ok) {
        return {
          error: `Cooldown active. Try again in **${getDurationText(cooldown.remainingMs)}**.`
        };
      }

      challenger.wallet -= bet;
      const duel = {
        id: crypto.randomUUID(),
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        type: duelType,
        challengerId: interaction.user.id,
        targetId: target.id,
        bet,
        coinSide,
        createdAt: nowMs(),
        resolved: false,
        messageId: null,
        channel: interaction.channel
      };

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "duel-created",
        action: duelType,
        amount: bet,
        walletAfter: challenger.wallet,
        metadata: { coinSide }
      });

      return { duel, challengerWallet: challenger.wallet };
    });

    if (created.error) {
      await createErrorReply(interaction, "Duel Failed", created.error);
      return true;
    }

    const duel = created.duel;
    activeDuels.set(duel.id, duel);

    const sent = await interaction.reply({
      content: `<@${target.id}>`,
      embeds: [
        createEmbed({
          title: "Duel Request",
          color: COLOR_INFO,
          description: `${interaction.user} challenged ${target} to **${duelType}**.`,
          fields: [
            { name: "Bet (each)", value: formatCurrency(duel.bet), inline: true },
            { name: "Total Pot", value: formatCurrency(duel.bet * 2), inline: true },
            ...(duel.coinSide
              ? [{ name: "Challenger Side", value: duel.coinSide, inline: true }]
              : [])
          ],
          footer: "Target has 60s to accept or decline."
        })
      ],
      components: [createDuelButtons(duel.id)],
      allowedMentions: { users: [target.id] },
      withResponse: true
    });
    duel.messageId = sent.resource.message.id;

    duel.timeout = setTimeout(async () => {
      const pending = activeDuels.get(duel.id);
      if (!pending || pending.resolved) return;
      pending.resolved = true;
      await db.withGuildLock(pending.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const challenger = ensureProfileLocked(guild, pending.challengerId);
        challenger.wallet += pending.bet;
        appendTransaction(guild, settings, {
          guildId: pending.guildId,
          userId: pending.challengerId,
          targetUserId: pending.targetId,
          type: "duel-timeout-refund",
          action: pending.type,
          amount: pending.bet,
          walletAfter: challenger.wallet,
          metadata: {}
        });
      });
      const message = await pending.channel.messages.fetch(pending.messageId).catch(() => null);
      if (message) {
        await message
          .edit(
            withBrandAssets(
              {
                embeds: [
                  createEmbed({
                    title: "Duel Expired",
                    color: COLOR_WARN,
                    description: "No response received. Challenger bet was refunded."
                  })
                ],
                components: [createDuelButtons(pending.id, true)]
              },
              message
            )
          )
          .catch(() => null);
      }
      activeDuels.delete(pending.id);
    }, 60_000);

    return true;
  };

  const handleAdminSimpleMoney = async ({ interaction, action }) => {
    const access = await assertAccess(interaction, {
      commandName: interaction.commandName,
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    const amount = interaction.options.getInteger("amount", true);
    if (target.bot) {
      await createErrorReply(interaction, "Admin Action Failed", "Target cannot be a bot.");
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, target.id);

      if (action === "setbalance") {
        profile.wallet = amount;
      } else if (action === "addmoney") {
        profile.wallet += amount;
      } else if (action === "removemoney") {
        profile.wallet = Math.max(0, profile.wallet - amount);
      } else if (action === "setbank") {
        profile.bank = amount;
      } else if (action === "setwins") {
        profile.wins = amount;
      }

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "admin-edit",
        action,
        amount,
        metadata: { wallet: profile.wallet, bank: profile.bank, wins: profile.wins }
      });

      await sendLogEmbed(
        interaction.guild,
        settings,
        createEmbed({
          title: "Gambling Admin Action",
          color: COLOR_WARN,
          description: `${interaction.user} used \`/${action}\` on ${target}.`,
          fields: [
            { name: "Wallet", value: formatCurrency(profile.wallet), inline: true },
            { name: "Bank", value: formatCurrency(profile.bank), inline: true },
            { name: "Wins", value: `${profile.wins}`, inline: true }
          ]
        })
      );

      return { wallet: profile.wallet, bank: profile.bank, wins: profile.wins };
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Admin Update Complete",
          color: COLOR_SUCCESS,
          description: `Updated ${target}'s profile.`,
          fields: [
            { name: "Wallet", value: formatCurrency(result.wallet), inline: true },
            { name: "Bank", value: formatCurrency(result.bank), inline: true },
            { name: "Wins", value: `${result.wins}`, inline: true }
          ]
        })
      ],
      flags: MessageFlags.Ephemeral
    });

    return true;
  };

  const handleAdminResetProfile = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "resetgamblingprofile",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    if (target.bot) {
      await createErrorReply(interaction, "Reset Failed", "Target cannot be a bot.");
      return true;
    }

    await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      guild.profiles[target.id] = createProfileDefaults({
        userId: target.id,
        guildId: interaction.guildId
      });
      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "admin-reset-profile",
        amount: 0,
        metadata: {}
      });
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Profile Reset",
          color: COLOR_SUCCESS,
          description: `${target}'s gambling profile has been reset.`,
          thumbnail: rulesThumbnailUrl
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminResetCooldown = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "resetcooldown",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    const input = interaction.options.getString("command_or_all", true).toLowerCase();

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, target.id);
      if (input === "all") {
        profile.cooldowns = {};
      } else {
        delete profile.cooldowns[input];
      }

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: "admin-reset-cooldown",
        amount: 0,
        metadata: { command: input }
      });

      return { command: input };
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Cooldown Reset",
          color: COLOR_SUCCESS,
          description:
            result.command === "all"
              ? `Cleared all cooldowns for ${target}.`
              : `Cleared \`${result.command}\` cooldown for ${target}.`
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminItemEdit = async (interaction, mode) => {
    const access = await assertAccess(interaction, {
      commandName: interaction.commandName,
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    const itemId = interaction.options.getString("item", true);
    const amount = interaction.options.getInteger("amount") || 1;
    const item = SHOP_ITEMS[itemId];
    if (!item) {
      await createErrorReply(interaction, "Item Edit Failed", "Unknown item.");
      return true;
    }

    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, target.id);
      if (mode === "remove") {
        if (!decrementItem(profile, itemId, amount)) {
          return { error: "Target does not have enough of this item." };
        }
      } else {
        incrementItem(profile, itemId, amount);
      }

      appendTransaction(guild, settings, {
        guildId: interaction.guildId,
        userId: interaction.user.id,
        targetUserId: target.id,
        type: `admin-item-${mode}`,
        amount,
        metadata: { itemId }
      });

      return { total: getItemAmount(profile, itemId) };
    });

    if (result.error) {
      await createErrorReply(interaction, "Item Edit Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Item Edit Complete",
          color: COLOR_SUCCESS,
          description: `${mode === "remove" ? "Removed" : "Added"} **${amount}x ${item.name}** ${
            mode === "remove" ? "from" : "to"
          } ${target}.`,
          fields: [{ name: "Target Total", value: `${result.total}`, inline: true }]
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminSetChannel = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "setchannelgambling",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const channel = interaction.options.getChannel("channel", true);
    const updated = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      settings.channelId = channel.id;
      guild.settings = settings;
      return settings.channelId;
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling Channel Updated",
          color: COLOR_SUCCESS,
          description: `All gambling commands are now restricted to <#${updated}>.`
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminEnableDisable = async (interaction, enabled) => {
    const access = await assertAccess(interaction, {
      commandName: enabled ? "enablegambling" : "disablegambling",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      settings.enabled = enabled;
      guild.settings = settings;
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: enabled ? "Gambling Enabled" : "Gambling Disabled",
          color: enabled ? COLOR_SUCCESS : COLOR_WARN,
          description: enabled
            ? "Players can now use gambling commands again."
            : "Player gambling commands are now disabled."
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminSetCooldown = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "setgamblingcooldown",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const command = interaction.options.getString("command", true).toLowerCase();
    const seconds = interaction.options.getInteger("seconds", true);
    if (
      !MANAGED_COMMANDS.has(command) &&
      !CASINO_COMMANDS.has(command) &&
      !PLAYER_COMMANDS.has(command)
    ) {
      await createErrorReply(interaction, "Cooldown Update Failed", "Unknown gambling command.");
      return true;
    }

    await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      settings.cooldowns[command] = seconds;
      guild.settings = settings;
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Cooldown Updated",
          color: COLOR_SUCCESS,
          description: `\`${command}\` cooldown is now **${seconds}s**.`
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminSetBetLimit = async (interaction, mode) => {
    const access = await assertAccess(interaction, {
      commandName: mode === "min" ? "setminbet" : "setmaxbet",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const amount = interaction.options.getInteger("amount", true);
    const result = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      if (mode === "min") {
        if (amount > settings.maxBet)
          return { error: "Minimum bet cannot exceed current maximum bet." };
        settings.minBet = amount;
      } else {
        if (amount < settings.minBet)
          return { error: "Maximum bet cannot be lower than current minimum bet." };
        settings.maxBet = amount;
      }
      guild.settings = settings;
      return { minBet: settings.minBet, maxBet: settings.maxBet };
    });

    if (result.error) {
      await createErrorReply(interaction, "Bet Limit Update Failed", result.error);
      return true;
    }

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Bet Limits Updated",
          color: COLOR_SUCCESS,
          fields: [
            { name: "Min Bet", value: formatCurrency(result.minBet), inline: true },
            { name: "Max Bet", value: formatCurrency(result.maxBet), inline: true }
          ]
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminViewStats = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "viewgamblingstats",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const stats = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profiles = Object.values(guild.profiles || {}).map((profile) =>
        sanitizeProfile(profile, profile.userId, interaction.guildId)
      );
      const totals = profiles.reduce(
        (acc, profile) => {
          acc.wallet += profile.wallet;
          acc.bank += profile.bank;
          acc.gambled += profile.totalGambled;
          acc.won += profile.totalWon;
          acc.lost += profile.totalLost;
          acc.games += profile.gamesPlayed;
          return acc;
        },
        { wallet: 0, bank: 0, gambled: 0, won: 0, lost: 0, games: 0 }
      );
      return {
        settings,
        profiles: profiles.length,
        transactions: Array.isArray(guild.transactions) ? guild.transactions.length : 0,
        ...totals
      };
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Gambling System Stats",
          color: COLOR_INFO,
          thumbnail: rulesThumbnailUrl,
          fields: [
            { name: "Enabled", value: stats.settings.enabled ? "Yes" : "No", inline: true },
            { name: "Channel", value: `<#${stats.settings.channelId}>`, inline: true },
            { name: "Profiles", value: `${stats.profiles}`, inline: true },
            { name: "Wallet Total", value: formatCurrency(stats.wallet), inline: true },
            { name: "Bank Total", value: formatCurrency(stats.bank), inline: true },
            {
              name: "Net Worth Total",
              value: formatCurrency(stats.wallet + stats.bank),
              inline: true
            },
            { name: "Total Gambled", value: formatCurrency(stats.gambled), inline: true },
            { name: "Total Won", value: formatCurrency(stats.won), inline: true },
            { name: "Total Lost", value: formatCurrency(stats.lost), inline: true },
            { name: "Games Played", value: `${stats.games}`, inline: true },
            { name: "Transactions", value: `${stats.transactions}`, inline: true }
          ]
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminViewTransactions = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "viewplayertransactions",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const target = interaction.options.getUser("user", true);
    const limit = interaction.options.getInteger("limit") || 10;

    const lines = await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      getAndNormalizeSettingsLocked(guild);
      const txs = (guild.transactions || [])
        .filter((tx) => tx.userId === target.id || tx.targetUserId === target.id)
        .slice(-limit)
        .reverse()
        .map((tx) => {
          const who =
            tx.userId === target.id
              ? "Actor"
              : tx.targetUserId === target.id
                ? "Target"
                : "Related";
          return `• <t:${Math.floor((tx.timestamp || nowMs()) / 1000)}:R> | ${tx.type}${
            tx.action ? `/${tx.action}` : ""
          } | ${who} | ${formatCurrency(Math.abs(toSafeInt(tx.amount, 0)))}`.slice(0, 300);
        });
      return txs.length ? txs : ["No transactions found for this user."];
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: `Transactions • ${target.username}`,
          color: COLOR_INFO,
          description: lines.join("\n").slice(0, 4000)
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminGameLock = async (interaction, lockValue) => {
    const access = await assertAccess(interaction, {
      commandName: lockValue ? "lockgame" : "unlockgame",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const game = interaction.options.getString("game", true);
    await db.withGuildLock(interaction.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      settings.lockedGames[game] = lockValue;
      guild.settings = settings;
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: lockValue ? "Game Locked" : "Game Unlocked",
          color: lockValue ? COLOR_WARN : COLOR_SUCCESS,
          description: `\`/${game}\` is now ${lockValue ? "locked" : "unlocked"}.`
        })
      ],
      flags: MessageFlags.Ephemeral
    });
    return true;
  };

  const handleAdminWipeConfirm = async (interaction) => {
    const access = await assertAccess(interaction, {
      commandName: "wipeeconomyconfirm",
      requireAdmin: true,
      allowWhenDisabled: true
    });
    if (!access.ok) return true;

    const id = crypto.randomUUID();
    pendingWipes.set(id, {
      id,
      guildId: interaction.guildId,
      requestedBy: interaction.user.id,
      createdAt: nowMs()
    });

    await interaction.reply({
      embeds: [
        createEmbed({
          title: "Confirm Economy Wipe",
          color: COLOR_ERROR,
          description:
            "This will permanently wipe all gambling profiles and transaction history for this server.",
          footer: "This confirmation expires in 60 seconds."
        })
      ],
      components: [createWipeButtons(id)],
      flags: MessageFlags.Ephemeral
    });

    setTimeout(() => pendingWipes.delete(id), 60_000);
    return true;
  };

  const handleChatInput = async (interaction) => {
    const commandName = interaction.commandName;
    if (!MANAGED_COMMANDS.has(commandName)) return false;

    if (commandName === "coinflip") {
      return handleCoinflipBet(interaction);
    }

    if (commandName === "leaderboard") {
      const type = String(interaction.options.getString("type") || "xp").toLowerCase();
      if (type === "xp") return false;
      return handleEconomyLeaderboardType(interaction, type);
    }

    if (commandName === "profile") {
      const view = String(interaction.options.getString("view") || "combined").toLowerCase();
      if (view !== "economy") return false;
      return handleEconomyProfileOnly(interaction);
    }

    if (commandName === "gamblinghelp") return handleGamblingHelp(interaction);
    if (commandName === "gamblingadminhelp") return handleGamblingAdminHelp(interaction);
    if (commandName === "balance") return handleBalance(interaction);
    if (commandName === "deposit") return handleDeposit(interaction);
    if (commandName === "withdraw") return handleWithdraw(interaction);
    if (commandName === "pay") return handlePay(interaction);
    if (commandName === "daily")
      return handleTimedReward(interaction, "daily", REWARD_VALUES.daily);
    if (commandName === "weekly")
      return handleTimedReward(interaction, "weekly", REWARD_VALUES.weekly);
    if (commandName === "monthly")
      return handleTimedReward(interaction, "monthly", REWARD_VALUES.monthly);
    if (commandName === "work") return handleWork(interaction);
    if (commandName === "beg") return handleBeg(interaction);
    if (commandName === "crime") return handleCrime(interaction);
    if (commandName === "rob") return handleRob(interaction);
    if (commandName === "inventory") return handleInventory(interaction);
    if (commandName === "shop") return handleShop(interaction);
    if (commandName === "buy") return handleBuy(interaction);
    if (commandName === "use") return handleUseItem(interaction);
    if (commandName === "giveitem") return handleGiveItem(interaction);
    if (commandName === "dice") return handleDice(interaction);
    if (commandName === "slots") return handleSlots(interaction);
    if (commandName === "blackjack") return handleBlackjack(interaction);
    if (commandName === "roulette") return handleRoulette(interaction);
    if (commandName === "mines") return handleMines(interaction);
    if (commandName === "higherlower") return handleHigherLower(interaction);
    if (commandName === "rpsbet") return handleRpsBet(interaction);
    if (commandName === "crash") return handleCrash(interaction);
    if (commandName === "poker") return handlePoker(interaction);
    if (commandName === "wheel") return handleWheel(interaction);
    if (commandName === "guessnumber") return handleGuessNumber(interaction);
    if (commandName === "doubleornothing") return handleDoubleOrNothing(interaction);
    if (commandName === "duelbet") return createDuelChallenge(interaction, "duelbet");
    if (commandName === "rpsduel") return createDuelChallenge(interaction, "rpsduel");
    if (commandName === "coinflipduel") return createDuelChallenge(interaction, "coinflipduel");
    if (commandName === "setbalance")
      return handleAdminSimpleMoney({ interaction, action: "setbalance" });
    if (commandName === "addmoney")
      return handleAdminSimpleMoney({ interaction, action: "addmoney" });
    if (commandName === "removemoney")
      return handleAdminSimpleMoney({ interaction, action: "removemoney" });
    if (commandName === "setbank")
      return handleAdminSimpleMoney({ interaction, action: "setbank" });
    if (commandName === "setwins")
      return handleAdminSimpleMoney({ interaction, action: "setwins" });
    if (commandName === "resetgamblingprofile") return handleAdminResetProfile(interaction);
    if (commandName === "resetcooldown") return handleAdminResetCooldown(interaction);
    if (commandName === "giveitemadmin") return handleAdminItemEdit(interaction, "give");
    if (commandName === "removeitemadmin") return handleAdminItemEdit(interaction, "remove");
    if (commandName === "setchannelgambling") return handleAdminSetChannel(interaction);
    if (commandName === "enablegambling") return handleAdminEnableDisable(interaction, true);
    if (commandName === "disablegambling") return handleAdminEnableDisable(interaction, false);
    if (commandName === "setgamblingcooldown") return handleAdminSetCooldown(interaction);
    if (commandName === "setminbet") return handleAdminSetBetLimit(interaction, "min");
    if (commandName === "setmaxbet") return handleAdminSetBetLimit(interaction, "max");
    if (commandName === "viewgamblingstats") return handleAdminViewStats(interaction);
    if (commandName === "viewplayertransactions") return handleAdminViewTransactions(interaction);
    if (commandName === "wipeeconomyconfirm") return handleAdminWipeConfirm(interaction);
    if (commandName === "lockgame") return handleAdminGameLock(interaction, true);
    if (commandName === "unlockgame") return handleAdminGameLock(interaction, false);
    return false;
  };

  const handleBlackjackButton = async (interaction, action, gameId) => {
    const game = activeBlackjack.get(gameId);
    if (!game) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Blackjack",
            description: "This blackjack game has expired.",
            color: COLOR_WARN
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }
    if (interaction.user.id !== game.userId) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Blackjack",
            description: "Only the player can use these buttons.",
            color: COLOR_ERROR
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }
    if (game.finished) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Blackjack",
            description: "This game is already finished.",
            color: COLOR_WARN
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    if (action === "hit") {
      game.playerHand.push(game.deck.pop());
      const state = blackjackValue(game.playerHand);
      if (state.isBust) {
        await interaction.deferUpdate();
        await finalizeBlackjack(gameId, "bust");
        return true;
      }
      await interaction.update({
        embeds: [createBlackjackEmbed(game, true)],
        components: [createBlackjackButtons(game)]
      });
      return true;
    }

    if (action === "double") {
      if (game.doubledDown) {
        await interaction.reply({
          embeds: [
            createEmbed({
              title: "Blackjack",
              description: "You already doubled down.",
              color: COLOR_WARN
            })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }

      const extra = await db.withGuildLock(game.guildId, async ({ guild }) => {
        const profile = ensureProfileLocked(guild, game.userId);
        if (profile.wallet < game.bet) {
          return { error: "You do not have enough wallet balance to double down." };
        }
        profile.wallet -= game.bet;
        game.betTotal += game.bet;
        game.doubledDown = true;
        return { ok: true };
      });

      if (extra.error) {
        await interaction.reply({
          embeds: [
            createEmbed({ title: "Blackjack", description: extra.error, color: COLOR_ERROR })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }

      game.playerHand.push(game.deck.pop());
      await interaction.deferUpdate();
      await finalizeBlackjack(gameId, "double");
      return true;
    }

    await interaction.deferUpdate();
    await finalizeBlackjack(gameId, "stand");
    return true;
  };

  const handleMinesButton = async (interaction, action, gameId, cellIndexRaw) => {
    const game = activeMines.get(gameId);
    if (!game) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Mines",
            description: "This mines game has expired.",
            color: COLOR_WARN
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }
    if (interaction.user.id !== game.userId) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Mines",
            description: "Only the player can use this game.",
            color: COLOR_ERROR
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }
    if (game.finished) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "Mines",
            description: "This game is already finished.",
            color: COLOR_WARN
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    if (action === "cashout") {
      game.finished = true;
      clearTimeout(game.timeout);
      const outcome = await db.withGuildLock(game.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const profile = ensureProfileLocked(guild, game.userId);
        const multiplier = minesMultiplier(game.minesCount, game.revealed.size);
        let payout = Math.floor(game.bet * multiplier);
        payout = Math.floor(payout * getGamblingMultiplier(profile));
        profile.wallet += payout;
        markGameOutcome(profile, { game: "mines", bet: game.bet, payout });
        appendTransaction(guild, settings, {
          guildId: game.guildId,
          userId: game.userId,
          targetUserId: null,
          type: "game",
          action: "mines",
          amount: game.bet,
          payout,
          metadata: { revealed: game.revealed.size, cashedOut: true }
        });
        return { payout, wallet: profile.wallet, multiplier };
      });

      await interaction.update({
        embeds: [
          createEmbed({
            title: "Mines Cash Out",
            color: COLOR_SUCCESS,
            description: `You cashed out safely.`,
            fields: [
              { name: "Revealed", value: `${game.revealed.size}`, inline: true },
              { name: "Multiplier", value: `${outcome.multiplier}x`, inline: true },
              { name: "Payout", value: formatCurrency(outcome.payout), inline: true },
              { name: "Wallet", value: formatCurrency(outcome.wallet), inline: true }
            ]
          })
        ],
        components: createMinesButtons(game, true, true)
      });
      activeMines.delete(gameId);
      return true;
    }

    const cellIndex = Number(cellIndexRaw);
    if (
      !Number.isInteger(cellIndex) ||
      cellIndex < 0 ||
      cellIndex > 8 ||
      game.revealed.has(cellIndex)
    ) {
      await interaction.reply({
        embeds: [createEmbed({ title: "Mines", description: "Invalid tile.", color: COLOR_ERROR })],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    if (game.mines.has(cellIndex)) {
      game.finished = true;
      clearTimeout(game.timeout);
      const outcome = await db.withGuildLock(game.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const profile = ensureProfileLocked(guild, game.userId);
        markGameOutcome(profile, { game: "mines", bet: game.bet, payout: 0 });
        appendTransaction(guild, settings, {
          guildId: game.guildId,
          userId: game.userId,
          targetUserId: null,
          type: "game",
          action: "mines",
          amount: game.bet,
          payout: 0,
          metadata: { hitMine: true, revealed: game.revealed.size }
        });
        return { wallet: profile.wallet };
      });

      await interaction.update({
        embeds: [
          createEmbed({
            title: "Mines",
            color: COLOR_ERROR,
            description: "You hit a mine and lost the bet.",
            fields: [
              { name: "Bet Lost", value: formatCurrency(game.bet), inline: true },
              { name: "Wallet", value: formatCurrency(outcome.wallet), inline: true }
            ]
          })
        ],
        components: createMinesButtons(game, true, true)
      });
      activeMines.delete(gameId);
      return true;
    }

    game.revealed.add(cellIndex);
    const safeTiles = 9 - game.minesCount;
    if (game.revealed.size >= safeTiles) {
      game.finished = true;
      clearTimeout(game.timeout);

      const outcome = await db.withGuildLock(game.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const profile = ensureProfileLocked(guild, game.userId);
        let payout = Math.floor(game.bet * minesMultiplier(game.minesCount, game.revealed.size));
        payout = Math.floor(payout * getGamblingMultiplier(profile));
        profile.wallet += payout;
        markGameOutcome(profile, { game: "mines", bet: game.bet, payout });
        appendTransaction(guild, settings, {
          guildId: game.guildId,
          userId: game.userId,
          targetUserId: null,
          type: "game",
          action: "mines",
          amount: game.bet,
          payout,
          metadata: { perfect: true }
        });
        return { payout, wallet: profile.wallet };
      });

      await interaction.update({
        embeds: [
          createEmbed({
            title: "Mines Perfect Clear",
            color: COLOR_SUCCESS,
            description: "You revealed all safe tiles.",
            fields: [
              { name: "Payout", value: formatCurrency(outcome.payout), inline: true },
              { name: "Wallet", value: formatCurrency(outcome.wallet), inline: true }
            ]
          })
        ],
        components: createMinesButtons(game, true, true)
      });
      activeMines.delete(gameId);
      return true;
    }

    const multiplier = minesMultiplier(game.minesCount, game.revealed.size);
    await interaction.update({
      embeds: [
        createEmbed({
          title: "Mines",
          color: COLOR_INFO,
          description: "Safe pick.",
          fields: [
            { name: "Revealed", value: `${game.revealed.size}`, inline: true },
            { name: "Current Multiplier", value: `${multiplier}x`, inline: true },
            {
              name: "Potential Payout",
              value: formatCurrency(Math.floor(game.bet * multiplier)),
              inline: true
            }
          ]
        })
      ],
      components: createMinesButtons(game)
    });
    return true;
  };

  const handleHigherLowerButton = async (interaction, guess, gameId) => {
    const game = activeHigherLower.get(gameId);
    if (!game) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "HigherLower",
            description: "This game has expired.",
            color: COLOR_WARN
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }
    if (interaction.user.id !== game.userId) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "HigherLower",
            description: "Only the player can click this.",
            color: COLOR_ERROR
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }
    if (game.finished) {
      await interaction.reply({
        embeds: [
          createEmbed({
            title: "HigherLower",
            description: "This game is already finished.",
            color: COLOR_WARN
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return true;
    }

    game.finished = true;
    clearTimeout(game.timeout);
    const second = randomInt(1, 13);
    let payout = 0;
    if (second === game.first) payout = game.bet;
    else if (
      (guess === "higher" && second > game.first) ||
      (guess === "lower" && second < game.first)
    ) {
      payout = Math.floor(game.bet * 1.9);
    }

    const outcome = await db.withGuildLock(game.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const profile = ensureProfileLocked(guild, game.userId);
      let finalPayout = payout;
      if (finalPayout > game.bet)
        finalPayout = Math.floor(finalPayout * getGamblingMultiplier(profile));
      profile.wallet += finalPayout;
      markGameOutcome(profile, { game: "higherlower", bet: game.bet, payout: finalPayout });
      appendTransaction(guild, settings, {
        guildId: game.guildId,
        userId: game.userId,
        targetUserId: null,
        type: "game",
        action: "higherlower",
        amount: game.bet,
        payout: finalPayout,
        metadata: { first: game.first, second, guess }
      });
      return { payout: finalPayout, wallet: profile.wallet };
    });

    await interaction.update({
      embeds: [
        createEmbed({
          title: "Higher or Lower",
          color:
            outcome.payout > game.bet
              ? COLOR_SUCCESS
              : outcome.payout === game.bet
                ? COLOR_WARN
                : COLOR_ERROR,
          description: `First card: **${game.first}**\nSecond card: **${second}**\nYou chose **${guess}**.`,
          fields: [
            { name: "Payout", value: formatCurrency(outcome.payout), inline: true },
            { name: "Wallet", value: formatCurrency(outcome.wallet), inline: true }
          ]
        })
      ],
      components: [createHigherLowerButtons(game, true)]
    });
    activeHigherLower.delete(gameId);
    return true;
  };

  const resolveDuel = async (duel, accepted, interaction) => {
    duel.resolved = true;
    clearTimeout(duel.timeout);

    if (!accepted) {
      await db.withGuildLock(duel.guildId, async ({ guild }) => {
        const settings = getAndNormalizeSettingsLocked(guild);
        const challenger = ensureProfileLocked(guild, duel.challengerId);
        challenger.wallet += duel.bet;
        appendTransaction(guild, settings, {
          guildId: duel.guildId,
          userId: duel.challengerId,
          targetUserId: duel.targetId,
          type: "duel-declined-refund",
          action: duel.type,
          amount: duel.bet,
          walletAfter: challenger.wallet,
          metadata: {}
        });
      });

      await interaction.update({
        embeds: [
          createEmbed({
            title: "Duel Declined",
            color: COLOR_WARN,
            description: `<@${duel.targetId}> declined the duel. Bet refunded to challenger.`
          })
        ],
        components: [createDuelButtons(duel.id, true)]
      });
      activeDuels.delete(duel.id);
      return true;
    }

    const settled = await db.withGuildLock(duel.guildId, async ({ guild }) => {
      const settings = getAndNormalizeSettingsLocked(guild);
      const challenger = ensureProfileLocked(guild, duel.challengerId);
      const target = ensureProfileLocked(guild, duel.targetId);

      if (target.wallet < duel.bet) {
        challenger.wallet += duel.bet;
        appendTransaction(guild, settings, {
          guildId: duel.guildId,
          userId: duel.challengerId,
          targetUserId: duel.targetId,
          type: "duel-cancel-refund",
          action: duel.type,
          amount: duel.bet,
          walletAfter: challenger.wallet,
          metadata: { reason: "target_insufficient_funds" }
        });
        return {
          error:
            "Target does not have enough wallet balance. Duel cancelled and challenger refunded."
        };
      }

      target.wallet -= duel.bet;
      const pot = duel.bet * 2;

      let winnerId = null;
      let details = "";

      if (duel.type === "duelbet") {
        winnerId = Math.random() < 0.5 ? duel.challengerId : duel.targetId;
        details = "Random duel roll decided the winner.";
      } else if (duel.type === "rpsduel") {
        const options = ["rock", "paper", "scissors"];
        const cChoice = randomPick(options);
        const tChoice = randomPick(options);
        const beats = { rock: "scissors", paper: "rock", scissors: "paper" };
        if (cChoice === tChoice) {
          winnerId = null;
          details = `Both chose **${cChoice}**. Tie.`;
        } else {
          winnerId = beats[cChoice] === tChoice ? duel.challengerId : duel.targetId;
          details = `Challenger: **${cChoice}** | Target: **${tChoice}**`;
        }
      } else if (duel.type === "coinflipduel") {
        const roll = Math.random() < 0.5 ? "heads" : "tails";
        winnerId = roll === duel.coinSide ? duel.challengerId : duel.targetId;
        details = `Coin landed on **${roll}**.`;
      }

      if (!winnerId) {
        challenger.wallet += duel.bet;
        target.wallet += duel.bet;
        markGameOutcome(challenger, { game: duel.type, bet: duel.bet, payout: duel.bet });
        markGameOutcome(target, { game: duel.type, bet: duel.bet, payout: duel.bet });
        appendTransaction(guild, settings, {
          guildId: duel.guildId,
          userId: duel.challengerId,
          targetUserId: duel.targetId,
          type: "duel-tie",
          action: duel.type,
          amount: duel.bet,
          metadata: { details }
        });
        return {
          tie: true,
          details,
          challengerWallet: challenger.wallet,
          targetWallet: target.wallet
        };
      }

      const loserId = winnerId === duel.challengerId ? duel.targetId : duel.challengerId;
      const winnerProfile = winnerId === duel.challengerId ? challenger : target;
      const loserProfile = loserId === duel.challengerId ? challenger : target;
      winnerProfile.wallet += pot;
      markGameOutcome(winnerProfile, { game: duel.type, bet: duel.bet, payout: pot });
      markGameOutcome(loserProfile, { game: duel.type, bet: duel.bet, payout: 0 });

      appendTransaction(guild, settings, {
        guildId: duel.guildId,
        userId: winnerId,
        targetUserId: loserId,
        type: "duel-win",
        action: duel.type,
        amount: pot,
        metadata: { details }
      });

      return {
        tie: false,
        winnerId,
        loserId,
        details,
        winnerWallet: winnerProfile.wallet
      };
    });

    if (settled.error) {
      await interaction.update({
        embeds: [
          createEmbed({ title: "Duel Cancelled", description: settled.error, color: COLOR_WARN })
        ],
        components: [createDuelButtons(duel.id, true)]
      });
      activeDuels.delete(duel.id);
      return true;
    }

    if (settled.tie) {
      await interaction.update({
        embeds: [
          createEmbed({
            title: "Duel Tied",
            color: COLOR_WARN,
            description: `${settled.details}\nBoth bets were refunded.`
          })
        ],
        components: [createDuelButtons(duel.id, true)]
      });
      activeDuels.delete(duel.id);
      return true;
    }

    await interaction.update({
      embeds: [
        createEmbed({
          title: "Duel Resolved",
          color: COLOR_SUCCESS,
          description: `${settled.details}\nWinner: <@${settled.winnerId}> won **${formatCurrency(
            duel.bet * 2
          )}**.`,
          fields: [
            { name: "Winner Wallet", value: formatCurrency(settled.winnerWallet), inline: true }
          ]
        })
      ],
      components: [createDuelButtons(duel.id, true)]
    });

    activeDuels.delete(duel.id);
    return true;
  };

  const handleButton = async (interaction) => {
    if (!interaction.isButton()) return false;
    if (!String(interaction.customId || "").startsWith("gbl:")) return false;

    const parts = interaction.customId.split(":");
    const group = parts[1];

    if (group === "blackjack") {
      const action = parts[2];
      const gameId = parts[3];
      return handleBlackjackButton(interaction, action, gameId);
    }

    if (group === "mines") {
      const action = parts[2];
      const gameId = parts[3];
      const cell = parts[4];
      return handleMinesButton(interaction, action, gameId, cell);
    }

    if (group === "hl") {
      const guess = parts[2];
      const gameId = parts[3];
      return handleHigherLowerButton(interaction, guess, gameId);
    }

    if (group === "duel") {
      const action = parts[2];
      const duelId = parts[3];
      const duel = activeDuels.get(duelId);
      if (!duel) {
        await interaction.reply({
          embeds: [
            createEmbed({
              title: "Duel",
              description: "This duel request expired.",
              color: COLOR_WARN
            })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }
      if (interaction.user.id !== duel.targetId) {
        await interaction.reply({
          embeds: [
            createEmbed({
              title: "Duel",
              description: "Only the challenged user can respond.",
              color: COLOR_ERROR
            })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }
      if (duel.resolved) {
        await interaction.reply({
          embeds: [
            createEmbed({
              title: "Duel",
              description: "This duel is already resolved.",
              color: COLOR_WARN
            })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }
      return resolveDuel(duel, action === "accept", interaction);
    }

    if (group === "wipe") {
      const action = parts[2];
      const wipeId = parts[3];
      const pending = pendingWipes.get(wipeId);
      if (!pending) {
        await interaction.reply({
          embeds: [
            createEmbed({
              title: "Wipe Economy",
              description: "This confirmation expired.",
              color: COLOR_WARN
            })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }
      if (
        interaction.user.id !== pending.requestedBy ||
        !hasAdminAccess(interaction)
      ) {
        await interaction.reply({
          embeds: [
            createEmbed({
              title: "Wipe Economy",
              description: "Only the requesting owner can use these buttons.",
              color: COLOR_ERROR
            })
          ],
          flags: MessageFlags.Ephemeral
        });
        return true;
      }
      if (action === "cancel") {
        pendingWipes.delete(wipeId);
        await interaction.update({
          embeds: [createEmbed({ title: "Economy Wipe Cancelled", color: COLOR_INFO })],
          components: [createWipeButtons(wipeId, true)]
        });
        return true;
      }
      if (action === "confirm") {
        await db.withGuildLock(pending.guildId, async ({ guild }) => {
          const settings = getAndNormalizeSettingsLocked(guild);
          guild.profiles = {};
          guild.transactions = [];
          appendTransaction(guild, settings, {
            guildId: pending.guildId,
            userId: interaction.user.id,
            targetUserId: null,
            type: "admin-wipe-economy",
            amount: 0,
            metadata: {}
          });
        });
        pendingWipes.delete(wipeId);
        await interaction.update({
          embeds: [
            createEmbed({
              title: "Economy Wiped",
              color: COLOR_ERROR,
              description: "All gambling profiles and transactions were reset for this guild."
            })
          ],
          components: [createWipeButtons(wipeId, true)]
        });
        return true;
      }
    }

    return false;
  };

  const handleModal = async () => false;

  return {
    commands,
    isManagedCommand: (name) => MANAGED_COMMANDS.has(name),
    handleChatInput,
    handleButton,
    handleModal,
    getEconomySummary,
    handleEconomyLeaderboardType
  };
}

module.exports = {
  createGamblingModule
};