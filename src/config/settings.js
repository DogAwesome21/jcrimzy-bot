"use strict";

const path = require("node:path");
const { DATA_DIR } = require("./paths");
const { readJsonStrict, writeJsonAtomic } = require("../utils/jsonFile");

const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");

const readPositiveInt = (name, fallback) => {
  const parsed = Number.parseInt(process.env[name], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const TEXT_CHANNEL = "text";

const SECTIONS = [
  { id: "roles", label: "Roles", description: "Who counts as owner, staff, manager and more" },
  {
    id: "channels",
    label: "Channels",
    description: "Where the bot posts logs, panels and replies"
  },
  {
    id: "categories",
    label: "Ticket categories",
    description: "Where each ticket type is created"
  },
  { id: "people", label: "People", description: "Specific users the bot refers to" },
  { id: "automod", label: "Automod", description: "Automatic message moderation" },
  { id: "texts", label: "Texts", description: "Messages the bot posts" },
  { id: "numbers", label: "Numbers", description: "DM broadcast limits and XP gain" },
  { id: "links", label: "Links", description: "Invite and website links" },
  {
    id: "maintenance",
    label: "Data cleanup",
    description: "Automatic cleanup so the data folder does not fill up"
  }
];

const role = (key, label, env, fallback, description, extra = {}) => ({
  key,
  label,
  section: "roles",
  type: "role",
  env,
  fallback,
  description,
  ...extra
});
const channel = (key, label, env, fallback, description) => ({
  key,
  label,
  section: "channels",
  type: "channel",
  env,
  fallback,
  description
});
const category = (ticketType, label, env, fallback) => ({
  key: `category_${ticketType}`,
  label: `${label} tickets category`,
  section: "categories",
  type: "category",
  env,
  fallback,
  description: `Category where ${label.toLowerCase()} ticket channels are created.`,
  ticketType
});

const AUTOMOD_ACTIONS = [
  { value: "delete", label: "Remove the message" },
  { value: "timeout", label: "Remove the message and time the member out" },
  { value: "log", label: "Only log it (the message stays)" }
];

const automodSetting = (group, setting) => ({ section: "automod", group, ...setting });

const automodRule = (id, group, { enabled, action, description, extra = [] }) => [
  automodSetting(group, {
    key: `automod${id}`,
    label: group,
    type: "boolean",
    fallback: enabled,
    description
  }),
  automodSetting(group, {
    key: `automod${id}Action`,
    label: `${group} action`,
    type: "select",
    options: AUTOMOD_ACTIONS,
    fallback: action,
    description: "What happens when a message breaks this rule."
  }),
  automodSetting(group, {
    key: `automod${id}TimeoutMs`,
    label: `${group} timeout (minutes)`,
    type: "number",
    fallback: 10,
    min: 1,
    max: 40320,
    unit: 60000,
    description: "How long the member is timed out when the action is to time them out."
  }),
  ...extra.map((setting) => automodSetting(group, setting)),
  automodSetting(group, {
    key: `automod${id}ExemptRoleIds`,
    label: `${group} exempt roles`,
    type: "roleList",
    fallback: [],
    description: "Members with these roles are not checked by this rule."
  }),
  automodSetting(group, {
    key: `automod${id}ExemptChannelIds`,
    label: `${group} exempt channels`,
    type: "channelList",
    fallback: [],
    description:
      "Messages in these channels are not checked by this rule. Pick a category to cover every channel inside it, for example your ticket category."
  })
];

const automodNumber = (key, label, fallback, min, max, description) => ({
  key,
  label,
  type: "number",
  fallback,
  min,
  max,
  unit: 1,
  description
});

const DEFINITIONS = [
  role(
    "ownerRoleId",
    "Owner role",
    "OWNER_ROLE_ID",
    "1437013714355228763",
    "Can use owner-only commands and the website management panel.",
    { danger: true }
  ),
  role(
    "staffRoleId",
    "Staff team role",
    "STAFF_TEAM_ROLE_ID",
    "1451316151429894155",
    "Can use staff commands (warn, giveaways, events, ...) and the website moderation panel.",
    { danger: true }
  ),
  role(
    "managerRoleId",
    "Manager role",
    "MANAGER_ROLE_ID",
    "1446824077317640245",
    "Can use the website management panel.",
    { danger: true }
  ),
  role(
    "ticketsSupportRoleId",
    "Ticket support role",
    "TICKETS_SUPPORT_ROLE_ID",
    "1475923785033978157",
    "Added to new tickets so support can see them."
  ),
  role(
    "partnershipManagerRoleId",
    "Partnership manager role",
    "PARTNERSHIP_MANAGER_ROLE_ID",
    null,
    "Pinged in partnership tickets and the only role (besides administrators) that can see them. While unset, partnership tickets use the normal staff roles."
  ),
  role(
    "countingExcludedRoleId",
    "Counting banned role",
    "NOCOUNTING_ROLE_ID",
    "1556001366567026718",
    "Number messages from this role are deleted in the counting channel."
  ),
  role(
    "strike1RoleId",
    "Strike 1 role",
    "STRIKE_1_ROLE_ID",
    "1467278661538414602",
    "Assigned on a member's 1st warning (/warn)."
  ),
  role(
    "strike2RoleId",
    "Strike 2 role",
    "STRIKE_2_ROLE_ID",
    "1467278953164181647",
    "Assigned on a member's 2nd warning (/warn), removing the Strike 1 role."
  ),

  channel(
    "transcriptChannelId",
    "Transcripts channel",
    "TRANSCRIPTS_CHANNEL_ID",
    "1474107659656495134",
    "Closed ticket transcripts are posted here."
  ),
  channel(
    "countingChannelId",
    "Counting channel",
    "COUNTING_CHANNEL_ID",
    "1437011416455315605",
    "The counting game runs in this channel."
  ),
  channel(
    "welcomeChannelId",
    "Welcome channel",
    "WELCOME_CHANNEL_ID",
    "1447550686026924042",
    "Welcome messages for new members."
  ),
  channel(
    "levelUpChannelId",
    "Level-up channel",
    "LEVEL_UP_CHANNEL_ID",
    "1447555834182897856",
    "Level-up announcements."
  ),
  channel(
    "moderationLogChannelId",
    "Moderation log channel",
    "MODERATION_LOG_CHANNEL_ID",
    "1444758244093464717",
    "All log embeds (bans, roles, deletes, settings changes) go here."
  ),
  channel(
    "pollsChannelId",
    "Polls channel",
    "POLLS_CHANNEL_ID",
    "1437011416455315601",
    "Default channel for /poll."
  ),
  channel(
    "generalChannelId",
    "General channel",
    "GENERAL_CHANNEL_ID",
    "1437011416455315604",
    "Default announcement channel for events."
  ),
  channel(
    "botCommandsChannelId",
    "Bot commands channel",
    "BOT_COMMANDS_CHANNEL_ID",
    "1447555568930783242",
    "Where members are pointed to run bot commands."
  ),
  {
    key: "suggestionsChannelId",
    label: "Suggestions channel",
    section: "channels",
    type: "channel",
    env: "SUGGESTIONS_CHANNEL_ID",
    fallback: (values) => values.botCommandsChannelId,
    description: "Where /suggest posts (follows the bot commands channel unless set)."
  },
  channel(
    "staffApplicationsChannelId",
    "Staff applications channel",
    "STAFF_APPLICATIONS_CHANNEL_ID",
    "1447547945514963046",
    "Staff application panel and submissions."
  ),
  channel(
    "playerApplicationsChannelId",
    "Player applications channel",
    "PLAYER_APPLICATIONS_CHANNEL_ID",
    "1447548187597471784",
    "Player application panel and submissions."
  ),
  channel(
    "absenceSetupChannelId",
    "Absence setup channel",
    "ABSENCE_SETUP_CHANNEL_ID",
    "1491672114863018025",
    "Where the absence ticket panel is posted."
  ),
  channel(
    "absenceReviewChannelId",
    "Absence review channel",
    "ABSENCE_REVIEW_CHANNEL_ID",
    "1491678933752741969",
    "Where absence requests are reviewed."
  ),
  channel(
    "compromisedAccountChannelId",
    "Security trap channel",
    "COMPROMISED_ACCOUNT_CHANNEL_ID",
    "1536863000982585506",
    "Posting here triggers the compromised-account kick."
  ),

  category("support", "Support", "SUPPORT_CATEGORY_ID", "1475940055494426718"),
  category("report", "Report", "REPORT_CATEGORY_ID", "1475925324155064380"),
  category("appeal", "Appeal", "APPEAL_CATEGORY_ID", "1475923791787065364"),
  category("partnership", "Partnership", "PARTNERSHIP_CATEGORY_ID", "1475925295919009865"),
  category("kill_ticket", "Kill ticket", "KILL_TICKET_CATEGORY_ID", "1481758957834862683"),

  {
    key: "killTicketOwnerUserId",
    label: "Kill ticket owner",
    section: "people",
    type: "user",
    env: "KILLTICKET_OWNER_USER_ID",
    fallback: "1531625320522842256",
    description: "Shown in the /killticket 'only the owner' message."
  },

  automodSetting("General", {
    key: "automodEnabled",
    label: "Automod",
    type: "boolean",
    fallback: false,
    description: "Master switch. While this is off, none of the automod rules do anything."
  }),
  automodSetting("General", {
    key: "automodNotice",
    label: "Tell members when a message is removed",
    type: "boolean",
    fallback: true,
    description: "Posts a short notice in the channel that disappears after a few seconds."
  }),
  automodSetting("General", {
    key: "automodExemptRoleIds",
    label: "Exempt roles (all rules)",
    type: "roleList",
    fallback: [],
    description:
      "Members with these roles are never checked. Staff, managers, owners and anyone who can manage messages are always exempt."
  }),
  automodSetting("General", {
    key: "automodExemptChannelIds",
    label: "Exempt channels (all rules)",
    type: "channelList",
    fallback: [],
    description:
      "Messages in these channels are never checked. Pick a category to cover every channel inside it, for example your ticket category."
  }),

  ...automodRule("Spam", "Spam filter", {
    enabled: true,
    action: "timeout",
    description: "Removes a member's recent messages when they send too many too quickly.",
    extra: [
      automodNumber(
        "automodSpamMessages",
        "Spam: messages allowed",
        5,
        2,
        20,
        "Sending this many messages inside the time window counts as spam."
      ),
      {
        ...automodNumber(
          "automodSpamWindowMs",
          "Spam: time window (seconds)",
          6,
          2,
          60,
          "The window in which the messages above are counted."
        ),
        unit: 1000
      }
    ]
  }),
  ...automodRule("Invites", "Invite filter", {
    enabled: true,
    action: "delete",
    description: "Removes Discord invite links to other servers.",
    extra: [
      {
        key: "automodInvitesAllowed",
        label: "Invite filter: allowed invite codes",
        type: "wordList",
        fallback: [],
        description:
          "Invite codes that are always fine, for example partner servers (the part after discord.gg/). Your own invite is always allowed."
      }
    ]
  }),
  ...automodRule("Links", "Link filter", {
    enabled: false,
    action: "delete",
    description: "Removes messages that contain a web link.",
    extra: [
      {
        key: "automodLinksAllowed",
        label: "Link filter: allowed websites",
        type: "wordList",
        fallback: [],
        description:
          "Websites that are always fine, for example tenor.com or youtube.com. Subdomains are included."
      }
    ]
  }),
  ...automodRule("Mentions", "Mass mention filter", {
    enabled: true,
    action: "timeout",
    description: "Removes messages that mention too many people or roles.",
    extra: [
      automodNumber(
        "automodMentionLimit",
        "Mass mentions: most mentions allowed",
        5,
        2,
        50,
        "A message with more mentions than this breaks the rule."
      )
    ]
  }),
  ...automodRule("Caps", "Capitals filter", {
    enabled: false,
    action: "delete",
    description: "Removes long messages that are mostly capital letters.",
    extra: [
      automodNumber(
        "automodCapsPercent",
        "Capitals: percentage",
        70,
        40,
        100,
        "A message breaks the rule when at least this percent of its letters are capitals."
      ),
      automodNumber(
        "automodCapsMinLength",
        "Capitals: shortest message checked",
        15,
        8,
        200,
        "Messages with fewer letters than this are never checked."
      )
    ]
  }),
  ...automodRule("Words", "Blocked words filter", {
    enabled: true,
    action: "delete",
    description: "Removes messages that contain a blocked word or phrase.",
    extra: [
      {
        key: "automodBlockedWords",
        label: "Blocked words",
        type: "wordList",
        fallback: [],
        description:
          "One word or phrase per line. Whole words only, capitals are ignored. The filter does nothing while this list is empty."
      }
    ]
  }),

  {
    key: "serverAdvertisement",
    label: "Server advertisement",
    section: "texts",
    type: "longText",
    fallback: "",
    max: 1900,
    description:
      "The advertisement that !ad posts in partnership tickets, written exactly as partners should paste it. @everyone is added at the top when you leave it out. Nobody is pinged when the bot posts it."
  },
  {
    key: "dmBotDelayMs",
    label: "DM broadcast delay (seconds)",
    section: "numbers",
    type: "number",
    env: "DMBOT_DELAY_SECONDS",
    fallback: 10,
    min: 1,
    max: 600,
    unit: 1000,
    envNumber: true,
    description: "Seconds between DMs in /dmbot. Higher is safer."
  },
  {
    key: "dmBotMaxTargets",
    label: "DM broadcast batch size",
    section: "numbers",
    type: "number",
    env: "DMBOT_MAX_TARGETS",
    fallback: 80,
    min: 1,
    max: 80,
    unit: 1,
    envNumber: true,
    description: "People per /dmbot batch (maximum 80)."
  },
  {
    key: "dmBotRetryBaseMs",
    label: "DM retry wait (seconds)",
    section: "numbers",
    type: "number",
    env: "DMBOT_RETRY_BASE_SECONDS",
    fallback: 5,
    min: 1,
    max: 300,
    unit: 1000,
    envNumber: true,
    description: "Base wait before retrying a DM that failed temporarily."
  },
  {
    key: "XP_COOLDOWN_MS",
    label: "XP cooldown (seconds)",
    section: "numbers",
    type: "number",
    fallback: 60,
    min: 1,
    max: 3600,
    unit: 1000,
    description: "Minimum seconds between XP gains per member."
  },
  {
    key: "XP_MIN_GAIN",
    label: "XP minimum per message",
    section: "numbers",
    type: "number",
    fallback: 10,
    min: 1,
    max: 1000,
    unit: 1,
    description: "Lowest XP a message can give."
  },
  {
    key: "XP_MAX_GAIN",
    label: "XP maximum per message",
    section: "numbers",
    type: "number",
    fallback: 25,
    min: 1,
    max: 1000,
    unit: 1,
    description: "Highest XP a message can give."
  },

  {
    key: "jcrimzyInviteUrl",
    label: "Server invite link",
    section: "links",
    type: "url",
    env: "JCRIMZY_INVITE_URL",
    fallback: "https://discord.gg/jcrimzy",
    description: "Invite link shown to members."
  },
  {
    key: "applicationsWebsiteUrl",
    label: "Applications website",
    section: "links",
    type: "url",
    fallback: "https://jcrimzy.com",
    description: "Website linked from application embeds."
  },
  {
    key: "dataCleanupEnabled",
    label: "Automatic data cleanup",
    section: "maintenance",
    type: "boolean",
    fallback: true,
    description: "Every few hours, remove old giveaway data and leftover files from the data folder."
  },
  {
    key: "countingCleanupEvery",
    label: "Counting cleanup every (numbers)",
    section: "maintenance",
    type: "number",
    fallback: 500,
    min: 50,
    max: 100000,
    unit: 1,
    description:
      "After this many more numbers have been counted, unused counting saves (people with 0) are cleaned up."
  },
  {
    key: "giveawayEntryRetentionDays",
    label: "Keep giveaway entrants for (days)",
    section: "maintenance",
    type: "number",
    fallback: 30,
    min: 1,
    max: 3650,
    unit: 1,
    description:
      "After this many days an ended giveaway forgets who entered. Winners stay, but it can no longer be rerolled."
  },
  {
    key: "giveawayRetentionDays",
    label: "Keep ended giveaways for (days)",
    section: "maintenance",
    type: "number",
    fallback: 365,
    min: 1,
    max: 3650,
    unit: 1,
    description: "After this many days an ended giveaway is removed completely."
  },
  {
    key: "staleFileRetentionDays",
    label: "Keep damaged-file copies for (days)",
    section: "maintenance",
    type: "number",
    fallback: 30,
    min: 1,
    max: 3650,
    unit: 1,
    description: "Copies the bot saves of a damaged data file (*.corrupt-*) are deleted after this long."
  }
];

const byKey = new Map(DEFINITIONS.map((definition) => [definition.key, definition]));

let store = { version: 1, overrides: {}, presence: null, bio: null };
let loaded = false;

const loadStore = () => {
  const parsed = readJsonStrict(SETTINGS_FILE);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    store = {
      version: 1,
      overrides: parsed.overrides && typeof parsed.overrides === "object" ? parsed.overrides : {},
      presence: parsed.presence && typeof parsed.presence === "object" ? parsed.presence : null,
      bio: typeof parsed.bio === "string" ? parsed.bio : null
    };
  }
  loaded = true;
  return store;
};

const ensureLoaded = () => (loaded ? store : loadStore());
const saveStore = () => writeJsonAtomic(SETTINGS_FILE, store);

const toRuntime = (definition, stored) => {
  if (definition.type === "number") return stored * definition.unit;
  return stored;
};

const toDisplay = (definition, runtime) => {
  if (definition.type === "number") return runtime / definition.unit;
  return runtime;
};

const envValue = (definition) => {
  if (!definition.env) return undefined;
  const raw = process.env[definition.env] || (definition.envAlt && process.env[definition.envAlt]);
  if (!raw) return undefined;
  if (definition.envNumber) {
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return definition.parseEnv ? definition.parseEnv(raw) : raw;
};

const resolve = (definition, values) => {
  const overrides = ensureLoaded().overrides;
  if (Object.prototype.hasOwnProperty.call(overrides, definition.key)) {
    return { stored: overrides[definition.key], source: "changed" };
  }
  const fromEnv = envValue(definition);
  if (fromEnv !== undefined) return { stored: fromEnv, source: "env" };
  const fallback =
    typeof definition.fallback === "function" ? definition.fallback(values) : definition.fallback;
  return { stored: fallback, source: "default" };
};

const baseValue = (definition, values) => {
  const fromEnv = envValue(definition);
  if (fromEnv !== undefined) return { stored: fromEnv, source: "env" };
  const fallback =
    typeof definition.fallback === "function" ? definition.fallback(values) : definition.fallback;
  return { stored: fallback, source: "default" };
};

const computeAll = () => {
  const values = {};
  const sources = {};
  for (const definition of DEFINITIONS) {
    const { stored, source } = resolve(definition, values);

    values[definition.key] = definition.type === "number" ? toRuntime(definition, stored) : stored;
    sources[definition.key] = source;
  }
  const dmBotMax = Math.min(values.dmBotMaxTargets, 80);
  values.dmBotMaxTargets = dmBotMax;
  return { values, sources };
};

module.exports = {
  SETTINGS_FILE,
  SECTIONS,
  DEFINITIONS,
  TEXT_CHANNEL,
  byKey,
  ensureLoaded,
  saveStore,
  computeAll,
  baseValue,
  toRuntime,
  toDisplay,
  readPositiveInt,
  getStore: ensureLoaded
};
