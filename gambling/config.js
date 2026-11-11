"use strict";

const DEFAULT_GAMBLING_CHANNEL_ID = process.env.GAMBLING_CHANNEL_ID || "1547430482910904360";
const DEFAULT_DATA_FILE = process.env.GAMBLING_DB_FILE || "data/gambling-db.json";
const MAX_CURRENCY_AMOUNT = Number.MAX_SAFE_INTEGER;

const STARTER_VALUES = {
  wallet: 2500,
  bank: 0,
  bankCapacity: 15000,
  level: 1,
  xp: 0,
  prestige: 0,
  reputation: 0
};

const DEFAULT_LIMITS = {
  minBet: 50,
  maxBet: MAX_CURRENCY_AMOUNT,
  minTransfer: 25,
  maxTransfer: 500_000,
  maxHistoryEntries: 6000,
  minAccountAgeHoursForRiskyActions: 24,
  robTargetMinWallet: 500
};

const REWARD_VALUES = {
  daily: 1500,
  weekly: 7000,
  monthly: 30000,
  workMin: 400,
  workMax: 1400,
  begMin: 100,
  begMax: 450
};

const DEFAULT_COOLDOWNS_SECONDS = {
  pay: 15,
  daily: 24 * 60 * 60,
  weekly: 7 * 24 * 60 * 60,
  monthly: 30 * 24 * 60 * 60,
  work: 30 * 60,
  beg: 10 * 60,
  crime: 20 * 60,
  rob: 40 * 60,
  coinflip: 3,
  dice: 4,
  slots: 5,
  blackjack: 8,
  roulette: 6,
  mines: 8,
  higherlower: 5,
  rpsbet: 4,
  crash: 5,
  poker: 6,
  wheel: 4,
  guessnumber: 4,
  doubleornothing: 4,
  duelbet: 12,
  rpsduel: 12,
  coinflipduel: 12
};

const GAME_NAMES = [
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
];

const SHOP_ITEMS = {
  banknote: {
    id: "banknote",
    name: "Banknote",
    description: "Increase your bank capacity by 5,000 when used.",
    price: 5000,
    stackable: true,
    usable: true
  },
  lucky_charm: {
    id: "lucky_charm",
    name: "Lucky Charm",
    description: "Gives +8% gambling payout boost for 30 minutes.",
    price: 8000,
    stackable: true,
    usable: true
  },
  shield: {
    id: "shield",
    name: "Shield",
    description: "Blocks one failed robbery attempt against you.",
    price: 4200,
    stackable: true,
    usable: true
  },
  robbery_gloves: {
    id: "robbery_gloves",
    name: "Robbery Gloves",
    description: "Permanently increases robbery success chance by +5% (max +25%).",
    price: 9000,
    stackable: true,
    usable: true
  },
  reward_booster: {
    id: "reward_booster",
    name: "Reward Booster",
    description: "Boosts non-casino earnings by +20% for 45 minutes.",
    price: 7000,
    stackable: true,
    usable: true
  },
  profile_badge: {
    id: "profile_badge",
    name: "Profile Badge",
    description: "Adds a cosmetic badge to your economy profile.",
    price: 3500,
    stackable: false,
    usable: true
  },
  mystery_box: {
    id: "mystery_box",
    name: "Mystery Box",
    description: "Open for a random cash outcome.",
    price: 2800,
    stackable: true,
    usable: true
  }
};

const PLAYER_HELP_CATEGORIES = [
  {
    title: "Economy",
    commands: [
      ["/balance [user]", "Show wallet, bank, and net worth."],
      ["/deposit <amount>", "Move money from wallet to bank."],
      ["/withdraw <amount>", "Move money from bank to wallet."],
      ["/pay <user> <amount>", "Transfer money safely to another player."],
      ["/daily", "Claim your daily reward."],
      ["/weekly", "Claim your weekly reward."],
      ["/monthly", "Claim your monthly reward."],
      ["/work", "Work for random earnings."],
      ["/beg", "Small random reward command."],
      ["/crime", "Risk money for a bigger payout."],
      ["/rob <user>", "Attempt a risky robbery."],
      ["/profile [user]", "View gambling/economy stats."],
      ["/inventory [user]", "View item inventory."],
      ["/leaderboard [type]", "View economy leaderboards."],
      ["/shop", "Browse available shop items."],
      ["/buy <item> [amount]", "Buy shop items."],
      ["/use <item>", "Use an item from your inventory."],
      ["/giveitem <user> <item> [amount]", "Transfer item(s) to another player."]
    ]
  },
  {
    title: "Casino",
    commands: [
      ["/coinflip <bet> <heads_or_tails>", "Fast 50/50 flip."],
      ["/dice <bet> [prediction]", "Roll the dice for payout."],
      ["/slots <bet>", "Weighted slot machine with jackpots."],
      ["/blackjack <bet>", "Interactive blackjack with buttons."],
      ["/roulette <bet> <choice>", "Classic roulette bet types."],
      ["/mines <bet> [mines_count]", "Interactive mines with cash out."],
      ["/higherlower <bet>", "Interactive higher/lower guess."],
      ["/rpsbet <bet> <rock_paper_scissors>", "Rock-paper-scissors wager."],
      ["/crash <bet> [cashout_target]", "Crash simulation with multipliers."],
      ["/poker <bet>", "Single-player simplified poker."],
      ["/wheel <bet>", "Spin wheel multipliers."],
      ["/guessnumber <bet> <number>", "Guess the number for high payout."],
      ["/doubleornothing <bet>", "Pure 50/50 double-up game."],
      ["/duelbet <user> <bet>", "Challenge user to a random duel."],
      ["/rpsduel <user> <bet>", "Challenge user to RPS duel."],
      ["/coinflipduel <user> <bet>", "Challenge user to coinflip duel."]
    ]
  },
  {
    title: "Utility",
    commands: [["/gamblinghelp", "Show this help menu."]]
  }
];

const ADMIN_HELP_CATEGORIES = [
  {
    title: "Economy Management",
    commands: [
      ["/setbalance <user> <amount>", "Set user wallet directly."],
      ["/addmoney <user> <amount>", "Add wallet currency."],
      ["/removemoney <user> <amount>", "Remove wallet currency."],
      ["/setbank <user> <amount>", "Set bank balance directly."],
      ["/setwins <user> <amount>", "Set wins stat."],
      ["/resetgamblingprofile <user>", "Reset one user profile."],
      ["/resetcooldown <user> <command_or_all>", "Clear cooldown(s)."]
    ]
  },
  {
    title: "Item Management",
    commands: [
      ["/giveitemadmin <user> <item> [amount]", "Grant inventory items."],
      ["/removeitemadmin <user> <item> [amount]", "Remove inventory items."]
    ]
  },
  {
    title: "System Control",
    commands: [
      ["/setchannelgambling <channel>", "Set gambling command channel."],
      ["/enablegambling", "Enable the gambling system."],
      ["/disablegambling", "Disable the gambling system."],
      ["/setgamblingcooldown <command> <seconds>", "Set per-command cooldown."],
      ["/setminbet <amount>", "Set global minimum bet."],
      ["/setmaxbet <amount>", "Set global maximum bet."],
      ["/viewgamblingstats", "View server economy totals."],
      ["/viewplayertransactions <user>", "View user transaction history."],
      ["/wipeeconomyconfirm", "Start confirm flow to wipe economy."],
      ["/lockgame <game>", "Disable one gambling game."],
      ["/unlockgame <game>", "Re-enable one gambling game."],
      ["/gamblingadminhelp", "Show this admin help menu."]
    ]
  }
];

const ROULETTE_RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36
]);

module.exports = {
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
};
