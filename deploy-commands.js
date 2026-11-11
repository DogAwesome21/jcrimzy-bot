"use strict";

const { loadCommands } = require("./src/loaders/commandLoader");

const MAX_COMMANDS_PER_SCOPE = 100;

const buildPayload = (dir) => {
  const { commands, sources, errors } = loadCommands(dir);
  if (errors.length) {
    throw new Error(`Refusing to deploy an incomplete command list:\n - ${errors.join("\n - ")}`);
  }
  const payload = [];
  const seen = new Set();
  for (const [name, command] of commands) {
    const json = command.data.toJSON();
    if (seen.has(json.name)) throw new Error(`Duplicate command name in payload: ${json.name}`);
    seen.add(json.name);
    if (!json.description) throw new Error(`Command ${name} has no description (${sources.get(name)})`);
    payload.push(json);
  }
  if (payload.length > MAX_COMMANDS_PER_SCOPE) {
    throw new Error(`Discord allows at most ${MAX_COMMANDS_PER_SCOPE} commands per scope; found ${payload.length}.`);
  }
  payload.sort((a, b) => a.name.localeCompare(b.name));
  return payload;
};

const parseArgs = (argv) => {
  const args = { dryRun: false, global: false, guild: null, allowRemove: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--global") args.global = true;
    else if (arg === "--allow-remove") args.allowRemove = true;
    else if (arg === "--guild") args.guild = argv[(i += 1)];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (args.global && args.guild) throw new Error("Use either --global or --guild, not both.");
  return args;
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const payload = buildPayload();
  console.log(`Payload built: ${payload.length} commands, all valid.`);

  if (args.dryRun) {
    console.log(payload.map((c) => `  /${c.name}`).join("\n"));
    console.log("Dry run only: nothing was sent to Discord.");
    return;
  }

  const config = require("./src/config");
  const { validateConfig } = require("./src/config/validate");
  const validation = validateConfig();
  if (!validation.ok) {
    validation.errors.forEach((e) => console.error(`[config] ${e}`));
    process.exit(1);
  }

  const { REST, Routes } = require("discord.js");
  const rest = new REST({ version: "10" }).setToken(config.token);
  const applicationId =
    process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID || (await rest.get(Routes.oauth2CurrentApplication())).id;

  const guildId = args.global ? null : args.guild || config.guildId;
  if (!args.global && !guildId) {
    throw new Error("No target. Pass --guild <id>, --global, or set GUILD_ID in the environment.");
  }
  const route = guildId
    ? Routes.applicationGuildCommands(applicationId, guildId)
    : Routes.applicationCommands(applicationId);
  const scope = guildId ? `guild ${guildId}` : "GLOBAL";

  const live = await rest.get(route);
  const liveNames = new Set(live.map((c) => c.name));
  const newNames = new Set(payload.map((c) => c.name));
  const added = payload.filter((c) => !liveNames.has(c.name)).map((c) => c.name);
  const removed = live.filter((c) => !newNames.has(c.name)).map((c) => c.name);
  console.log(`Target: ${scope}. Live commands: ${live.length}. To add: ${added.length}. To remove: ${removed.length}.`);
  if (added.length) console.log(`  add: ${added.join(", ")}`);
  if (removed.length) console.log(`  remove: ${removed.join(", ")}`);
  if (removed.length && !args.allowRemove) {
    throw new Error("This deploy would REMOVE live commands. Re-run with --allow-remove if that is intended.");
  }

  const result = await rest.put(route, { body: payload });
  console.log(`Registered ${result.length} commands in ${scope}.`);
  if (guildId) console.log("Guild commands appear immediately.");
  else console.log("Global commands can take up to about an hour to propagate to all servers.");
};

module.exports = { buildPayload, parseArgs };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
