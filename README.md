# Jcrimzy Events Bot

A Discord bot for the Jcrimzy Events community server, integrated with **jcrimzy.com**.

## Run

    node index.js

Put the bot token in `.env` as `DISCORD_TOKEN` (see `.env.example`).

## Slash commands

The bot does not register commands when it starts. After adding or removing a command, run this once:

    node deploy-commands.js --guild YOUR_GUILD_ID

Add `--allow-remove` if a command was removed.

## Website integration (`jcrimzy.com`)

1. Open **Admin Panel → Bot API, Webhooks & Audit** on the website and generate a scoped bot API key (`jc_bot_...`) with `bot:sync` and the application, event, verification, and role-sync scopes.
2. Add `WEBSITE_URL` and `WEBSITE_BOT_API_KEY` to `.env` (no Upstash Redis needed).
3. Restart the bot — settings, bot presence/bio, moderation cases, and live Discord application/interview notifications sync automatically through the website's **Discord Bot** admin tab.

### Website-connected commands

- `/apps list | view | decide` — review and decide website applications from Discord (staff)
- `/verify [code]` — verify your website account and sync Discord roles
- `/syncroles <member>` — force-sync a member's Discord roles to website RBAC (staff)
- `/eventinfo` & `/countdown` — pull live upcoming events from `jcrimzy.com` (falls back to local state if offline)
- `/playerapplications-setup` & `/staffapplications-setup` — post application embeds linking directly to `/apply`

*(Legacy Upstash Redis sync via `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and `WEBSYNC_SECRET` remains supported as a fallback if `WEBSITE_URL` / `WEBSITE_BOT_API_KEY` are unset.)*

## Good to know

- Saved data is in `data/`. If a file there is corrupted, the bot refuses to start and keeps a copy.
- The bot cleans up old data by itself. The limits are configurable on the website under **Discord Bot → Bot settings**.
