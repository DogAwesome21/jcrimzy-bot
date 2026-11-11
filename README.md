# Jcrimzy Events Bot

A Discord bot for the Jcrimzy Events server.

## Run

    node index.js

Put the bot token in `.env` as `DISCORD_TOKEN` (see `.env.example`).

## Slash commands

The bot does not register commands when it starts. After adding or removing a command, run this once:

    node deploy-commands.js --guild YOUR_GUILD_ID

Add `--allow-remove` if a command was removed.

## Settings

Change roles, channels, automod and texts on the website (Admin Hub). Changes apply within seconds and win over
`.env`. The website link needs `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and `WEBSYNC_SECRET`.

## Good to know

- Saved data is in `data/`. If a file there is corrupted, the bot refuses to start and keeps a copy.
- The bot cleans up old data by itself. The limits are on the website under "Data cleanup".
