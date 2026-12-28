# BUILD.md

Read this before changing anything. It is for AI agents and people working on this bot. If you change how the
project is built, update this file in the same change.

## What this is

A Discord.js v14 bot (CommonJS, Node 20) for one community server. It runs on a panel host with plain
`node index.js`. The owner wants it easy to upload and leave running.

## Owner rules (these beat general best practice)

- Start command stays `node index.js`. No build step.
- Keep it lean. Do not add tests, lint or format config, CI, TypeScript, docs folders, helper
  folders or dependencies. The only dependencies are `discord.js` and `dotenv`.
- No comments in code, ever. If you see one, remove it. No emoji in code (emoji inside user-facing text, like
  log titles and ticket circles, is intended).
- Never remove a feature, change permissions, or change a data format without asking first and explaining the risk.
- Explain things short and plain. The owner is a learning developer.
- When you finish, list every change. Say what was checked offline and what could not be tested live. Never
  claim something was tested in Discord unless it was.

## Layout

```
index.js               launcher: requires src and calls start()
deploy-commands.js     the only thing that registers slash commands (never on startup)
brand-assets.js        embed branding and the two jcrimzyevents images
gambling/              economy module: own database, settings and 53 commands
data/                  live JSON data. Never overwrite it.
src/index.js, app.js   startup, and buildApp() which works offline
src/config/            config object, settings registry, paths, startup validation
src/client/            client factory and shared client reference
src/loaders/           strict loaders for commands, events and interactions
src/commands/<type>/   one file per slash command
src/interactions/<x>/  buttons, modals, select menus
src/events/<group>/    one file per Discord listener
src/features/<area>/   the logic (tickets, xp, giveaways, counting, dmbot, automod, cases, cleanup ...)
src/services/          storage, router, action log, audit log, presence, settings, webSync
src/utils/, constants/ helpers, colour palette, log types
```

Every file needs a clear purpose. No empty or speculative modules. Split by responsibility.

## How things plug in

- **Command:** `src/commands/<type>/x.js` exports `{ data, execute(interaction), access? }`. `access` is
  `"owner"` or `"staff"`, enforced by the router. Special rules (like `/killticket`) are checked in `execute`.
  The router offers every chat command to the gambling module first.
- **Interaction:** `src/interactions/<area>/x.js` exports `{ id, matches(interaction), execute }`.
  Prefixes in use: `ticket:`, `absence:`, `giveaway:`, `dmbot:`, `sheetapps:`, `warnban:`, `warnbanmodal:`.
- **Event:** `src/events/<group>/x.js` exports `{ name, once, execute(client, ...args) }`. Several files may
  share an event. The loader catches and logs listener errors.
- **Loading is strict:** a module that fails to load or a duplicate command name stops startup. Never skip modules.
- **New commands** need `node deploy-commands.js --guild 1437011415478304801` once. Discord
  allows 100 commands; there are 96 now. Deploy refuses to remove live commands without `--allow-remove`.

## Config

- Use `const config = require("../../config")` and read `config.x` when you need it. Never copy or destructure
  an editable value at load time, or website changes stop working.
- Priority: website change (`data/settings.json`) > environment variable > built-in default.
- To add a setting: one entry in `DEFINITIONS` in `src/config/settings.js` (key, label, section, type, env,
  fallback, description). It shows on the website automatically.
  - Types: `role`, `channel`, `category`, `user`, `userList`, `number`, `url`, `boolean`, `select`
    (needs `options`), `roleList`, `channelList`, `wordList`.
  - A new type also needs a case in `settingsService` (`validate` and `formatValue`) and in the website's
    `management-panel.html`.
  - If it has an env name, add it to `src/config/validate.js` and `.env.example`.
  - `danger: true` puts it in the website's danger section.
- `ownerRoleId` and `managerRoleId` may only be changed by the server owner or owner role. The rule is in
  `src/services/webSync/access.js` and is checked again for every website request. Keep it.
- Secrets come only from the environment (`DISCORD_TOKEN`, also `TOKEN` or `BOT_TOKEN`). Never hardcode or print them.
- Build paths from `config.ROOT_DIR` and `config.DATA_DIR`, never the working directory.

## Data safety

- Live files: `bot-state.json`, `ticket-state.json`, `gambling-db.json`, `settings.json`, `cases.json`.
  Use `src/services/storage.js` and `src/utils/jsonFile.js`. Writes are atomic.
- Missing file means defaults. A malformed file must stop the bot from starting (a copy is kept as
  `*.corrupt-<time>`). Never fall back to defaults after a read error, or the next save wipes real data.
- Never reset, rewrite or tidy saved data as a side effect. Keep formats compatible.
- Only `src/features/maintenance/dataCleanup.js` may prune data. Do not add pruning anywhere else.
- Never include or overwrite `data/` when packaging.

## Data cleanup

Runs 1 minute after startup, then every 6 hours. Small listeners in `src/events/cleanup/` remove dead records
immediately. The master switch and limits are on the website under "Data cleanup" (`dataCleanupEnabled`,
`countingCleanupEvery` 500, `giveawayEntryRetentionDays` 30, `giveawayRetentionDays` 365,
`staleFileRetentionDays` 30). With the switch off nothing is removed.

It only touches:

- **Ended giveaways:** entrant list dropped after 30 days (count kept in `entryCount`, reroll then says too old),
  record deleted after a year. Running giveaways are never touched. Use `getGiveawayEntryCount` for counts.
- **Counting and warnings:** saves of 0 are removed (missing and 0 mean the same). Invite counts of 0 are kept
  because profile rank uses them.
- **Tickets:** record removed when its channel is deleted.
- **Reaction roles:** removed when their message, channel, role or custom emoji is deleted. `/reactionrole add`
  stores the channel in `botState.reactionRoleChannels` so the scheduled check can verify the message.
- **Files in data/:** `*.tmp` older than a day, and `*.corrupt-*` older than the retention.

The scheduled check removes a record only when Discord says unknown channel (10003) or unknown message (10008).
Any other error keeps it. XP, cases, invites, settings and `gambling-db.json` are never touched.
`runDataCleanup({ dryRun: true })` and `runLiveChecks({ dryRun: true })` report without changing anything.

## Discord rules

- Reply within 3 seconds. For slow work, `deferReply` first, then `editReply`. Never reply twice.
- Use `flags: MessageFlags.Ephemeral` (not `ephemeral: true`) and `withResponse: true` (not `fetchReply`).
- Channel renames are limited to 2 per 10 minutes. Do not await them without a timeout.
- Limits: embed title 256, description 4096, 25 fields, field name 256, value 1024, 6000 total; select menu 25
  options; custom ID 100; modal title and label 45. The helpers (`createCoolEmbed`, `sendActionLog`) clamp these.
- Cached members and messages can be partial. Never compare against an empty "before". Use the audit log or
  say "not available".
- No global catch that hides errors. Log with context and keep going.
- Do not remove intents (Server Members and Message Content are privileged and in use).

## Embeds and logging

- Colours come from `src/constants/colors.js` (`brand`, `info`, `success`, `warning`, `danger`, `moderation`).
  Never write a raw hex colour.
- Log everything with `sendActionLog({ guild, type, title, description, fields, executor })`. `type` comes from
  `src/constants/logTypes.js`. Find executors with `findAuditExecutor` (`src/services/auditLog.js`) and always
  handle "not found". Layout helpers are in `src/services/logFormat.js`.
- Before and after values must be exact. Log nothing rather than something unreliable.
- Posting commands take an optional `channel` through `src/utils/targetChannel.js`. Reuse it.

## Website link (webSync)

- The bot and the website (separate repo, Vercel) share one Upstash Redis. Nothing listens on the bot's host.
- The bot publishes `jcrimzybot:snapshot` and `jcrimzybot:cases`, and polls signed jobs from `jcrimzybot:queue`
  (`setSetting`, `resetSetting`, `setPresence`, `setBio`, `addNote`), writing `jcrimzybot:result:<id>`.
  Key names and job format are a contract with the website's `lib/panel-shared.js`. Change both together.
- Jobs are HMAC-signed with `WEBSYNC_SECRET`. Unsigned or expired jobs are ignored. The bot re-checks the
  person's roles for every job and never trusts the website's check. Settings still go through `settingsService`.
- One Upstash command per poll (`WEBSYNC_POLL_SECONDS`, default 10). Keep polling cheap.

## Cases and automod

- **Cases** (`src/features/moderation/cases.js`, `data/cases.json`): `/warn`, `/mod note`, the security trap,
  automod and audit-based events (ban, unban, kick, timeout) record cases. `recordAuditCase` skips actions by
  the bot itself, because that code records its own case. Use `recordCase` (never throws) so a disk problem
  cannot break a moderation action. Warning counts in `bot-state.json` are separate.
- **Automod** (`src/features/automod/automod.js`, called from `messageCreate`): off by default
  (`automodEnabled`). Staff, managers, owners, the server owner and members with Manage Messages are exempt.
  Each rule gets its settings from `automodRule()` in `settings.js` and `automod.js` reads them by prefix.
  To add a rule: an `automodRule(...)` entry, a check in `findViolation`, and the rule name in the website's
  `moderation-panel.js`.

## Prefix command `!ad`

The only prefix command (`src/features/tickets/partnershipAd.js`, from `messageCreate`). It runs only for the
Partnership manager role inside a partnership ticket, and posts with `allowedMentions: { parse: [] }` so the
`@everyone` in the text never pings. Keep both rules. The text is the `serverAdvertisement` setting.

## Sudo roles

`SUDO_ROLE_IDS` in `.env` (comma-separated role IDs, read into `config.sudoRoleIds` in `src/config/index.js`) plus
runtime additions/removals saved in `botState.sudoRoles` via `/sudo role` (`src/commands/moderation/sudo.js`,
`access: "owner"`) list roles that pass every role requirement. `memberHasRole` in `src/utils/discord.js` is the
single gate, so new role checks must use it. Sudo roles are also added to new ticket channels (`ticketRoles.js`),
the automod exempt list, the Partnership ad check and the gambling admin check. They are not in the settings registry
or the website on purpose. Discord's own permission checks (Ban Members and similar) are not affected.

## Staff alerts (DMs)

`src/features/alerts/alerts.js` sends a DM to a fixed list of users when a watched role is given, a member is
unbanned, or a message is deleted (one or in bulk) in the moderation log channel. The calls sit in
`guildMemberUpdate.js` (inside `logRoles`), `guildBanRemove.js`, `messageDeleteLog.js` and `messageDeleteBulk.js`.

- The recipient user IDs (`RECIPIENT_USER_IDS`) and extra watched role IDs (`EXTRA_WATCHED_ROLE_IDS`) are
  hardcoded at the top of the file on purpose. The owner does not want them in `.env`, the settings registry or
  the website. Do not move them.
- Owner, staff and manager roles are always watched. They are read from `config` when an alert fires.
- Alerts never throw and are never awaited by the handlers. A failed DM (closed DMs) is logged and skipped.

## Sheet applications (`/checkapps`) and whitelist (`/whitelist`)

`src/commands/applications/checkapps.js` (`access: "owner"`), `src/features/applications/sheetApplications.js`,
and `src/interactions/applications/sheetAppButtons.js` (`sheetapps:` prefix) read an applications Google Sheet as
CSV with Node's built-in `fetch` (no extra dependencies), optionally assign a role, and DM each matching applicant.

- **Sheet access:** `sheet` (Google Sheet link or ID), `status` (`Accepted` or `Denied`), `role`, and `message` are
  required options on `/checkapps`. The sheet must be shared as "Anyone with the link" (Viewer) or published to web
  as CSV.
- **Role handling:** `role` is always required by the command; when `status` is `Accepted`, `role` is assigned to
  eligible applicants who do not have it. When `status` is `Denied`, after verifying the user is not also
  accepted (in the sheet or notification cache), `role` is removed if the member already holds it. `amount`
  optionally caps how many eligible applicants are processed.
- **Columns:** Matches `Discord Id` (strictly numeric 15-25 digit snowflake), `Accepted`, and `Denied` (`TRUE`/`FALSE`).
  Blank or non-numeric Discord IDs are flagged to the command runner via an ephemeral manual-review embed with the
  applicant's username. All rows per Discord ID are grouped so any valid `Accepted` row always beats `Denied` (and
  conflicting rows never fall back to `Denied`).
- **Notification cache & list editing:** Successful Accepted/Denied DMs are cached per guild, sheet, and selected
  `role` in `botState.sheetNotifications` (`data/bot-state.json`). When `skip-existing` is `true` (default), members
  already notified for that decision and role (or holding the role, for `Accepted`) are skipped, and accepted users
  are never sent a `Denied` DM for that role. Before confirming, **View / Edit List** opens a paginated view (25 per
  page) with a select menu to remove specific users from the pending DM list.
- **DM format:** Sends the exact plain-text `message` input from the command (no embed, images, or edits), spaced
  by 1 second with `sendDmWithRetry`, and logs results via `sendActionLog`.
- **Minecraft whitelist (`/whitelist`):** `src/commands/applications/whitelist.js` (`access: "owner"`) and
  `src/features/applications/minecraftWhitelist.js` pull Minecraft usernames from the Google Sheet (`accepted` by
  default, or `all` / `not_denied`) plus optional comma-separated `extra` usernames, look up official UUIDs via Mojang's
  bulk API (`api.mojang.com/profiles/minecraft`), attach a ready-to-use `whitelist.json` file, and list any unresolved
  or invalid usernames alongside their Discord `@mention` and Discord username.

## Gambling module

`gambling/module.js` is large on purpose and has its own database and channel setting (`/setchannelgambling`).
Make small targeted edits only. Do not restructure it.

## Checking your work

Use a scratch copy or temporary files outside the project, and delete them before you finish.

1. Syntax and undefined names: ESLint with only `no-undef`, run from a folder outside the project.
2. Offline build:
   `BOT_DATA_DIR=$(mktemp -d) node -e 'const a=require("./src/app").buildApp();console.log(a.commands.size,a.handlers.length,a.listenerCount)'`
3. Command payloads: `node deploy-commands.js --dry-run`.
4. Behavior: drive the real handlers with fake objects in a temp script. Set `BOT_DATA_DIR` so `data/` is never
   touched, and `AUDIT_LOG_DELAY_MS=0`.
5. No circular `require`s.
6. Compare command definitions with the previous version. Unintended differences are bugs.

Test pitfalls: Discord IDs are strings (use BigInt for test IDs), permission flags are BigInts (no
`JSON.stringify`), and fake objects need every method the code calls (`inGuild`, `isMessageComponent`, ...).

## Packaging

Deliver one flat archive `jcrimzyeventsbot.tar.gz` (no top-level folder) with the project and `node_modules`,
and without `data/`, `.env`, `.apollo/`, `.config/` or old archives. Smoke test: extract into an empty folder
and run `node index.js` with a fake token in `.env`. It must reach the Discord login attempt.

## Before you hand over

- [ ] Existing commands, permissions and saved data behave the same unless the owner asked otherwise
- [ ] New editable values are in the settings registry, `validate.js` and `.env.example`
- [ ] No comments, no raw hex colours, no `ephemeral: true`, no config values copied at load time
- [ ] New commands are noted as needing `node deploy-commands.js`
- [ ] No temp files, tests or new dependencies left in the project
- [ ] README and this file are still accurate
- [ ] Your summary lists every change, what was checked offline, and what was not tested live
