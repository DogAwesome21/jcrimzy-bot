"use strict";

const { fetchUserSafe } = require("../../utils/discord");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const { getClient } = require("../../client/instance");
const config = require("../../config/index");
const { sendActionLog } = require("../../services/actionLog");
const { createCoolEmbed } = require("../../utils/embeds");
const { createRuntimeId, truncateForEmbed } = require("../../utils/text");
const { formatDurationShort, sleep } = require("../../utils/time");
const { COLORS } = require("../../constants/colors");

const pendingDmBotJobs = new Map();

const createApplyNowRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("Apply Now")
      .setStyle(ButtonStyle.Link)
      .setURL(config.applicationsWebsiteUrl)
  );

const createJoinBackRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("Join Back")
      .setStyle(ButtonStyle.Link)
      .setURL(config.jcrimzyInviteUrl)
  );

const createDmBotConfirmRow = (jobId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`dmbot:confirm:${jobId}`)
      .setLabel("Confirm")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`dmbot:cancel:${jobId}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Danger)
  );

const getDmBotChunkTargetIds = (job) => {
  const start = job.chunkIndex * config.dmBotMaxTargets;
  return job.targetIds.slice(start, start + config.dmBotMaxTargets);
};

const createDmBotPreviewEmbed = (job, targetIds, { dryRun = false, started = false } = {}) => {
  const title = dryRun
    ? "DM Broadcast Dry Run"
    : started
      ? "DM Broadcast Started"
      : "Confirm DM Broadcast";
  const batchLabel = `Batch ${job.chunkIndex + 1}/${job.totalChunks}`;
  const etaMs = Math.max(0, targetIds.length * config.dmBotDelayMs);
  const excludedRoles = job.excludedRoleIds.length
    ? job.excludedRoleIds.map((roleId) => `<@&${roleId}>`).join(", ")
    : "None";
  const targetPreview = targetIds.length
    ? targetIds
        .slice(0, 20)
        .map((userId) => `<@${userId}>`)
        .join(", ")
    : "No targets";

  return createCoolEmbed({
    title,
    color: dryRun ? COLORS.warning : started ? COLORS.success : COLORS.brand,
    description: truncateForEmbed(job.message, 1800),
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Target Role", value: `<@&${job.roleId}>`, inline: true },
      { name: "Not In Roles", value: excludedRoles, inline: true },
      { name: "Ping Mode", value: job.ping ? "Ping user" : "No ping", inline: true },
      { name: "Total Targets", value: `${job.targetIds.length}`, inline: true },
      { name: "This Batch", value: `${targetIds.length}`, inline: true },
      { name: "ETA", value: formatDurationShort(etaMs), inline: true },
      { name: "Targets Preview", value: truncateForEmbed(targetPreview, 1000), inline: false }
    ]
  }).setFooter({
    text: `${batchLabel} | ${Math.floor(config.dmBotDelayMs / 1000)}s between DMs | Max ${config.dmBotMaxTargets} per batch`
  });
};

const createDmBotMessageEmbed = (job) => {
  const embed = createCoolEmbed({
    title: job.title || "Jcrimzy Events Announcement",
    description: job.message,
    color: COLORS.brand,
    thumbnail: config.rulesThumbnailUrl,
    image: config.welcomeBannerUrl
  });

  embed.setFooter({ text: job.footer || "Jcrimzy Events" });
  return embed;
};

const createDmBotDmPayload = (job, userId) => {
  const payload = {
    embeds: [createDmBotMessageEmbed(job)],
    components: [createApplyNowRow()],
    allowedMentions: job.ping ? { users: [userId] } : { parse: [] }
  };

  if (job.ping) {
    payload.content = `<@${userId}>`;
  }

  return withBrandAssets(payload);
};

const storeDmBotJob = (job) => {
  const timeout = setTimeout(() => pendingDmBotJobs.delete(job.id), 15 * 60 * 1000);
  if (typeof timeout.unref === "function") timeout.unref();
  pendingDmBotJobs.set(job.id, { ...job, timeout });
};

const consumeDmBotJob = (jobId) => {
  const job = pendingDmBotJobs.get(jobId);
  if (!job) return null;
  pendingDmBotJobs.delete(jobId);
  if (job.timeout) clearTimeout(job.timeout);
  return job;
};

const collectDmBotTargets = async (guild, roleId, excludedRoleIds) => {
  await guild.members.fetch().catch((error) => {
    console.error("Failed to fully fetch members for /dmbot:", error);
  });

  return guild.members.cache
    .filter(
      (member) =>
        member.roles.cache.has(roleId) &&
        !member.user.bot &&
        !excludedRoleIds.some((excludedRoleId) => member.roles.cache.has(excludedRoleId))
    )
    .map((member) => member.id);
};

const isTemporaryDmFailure = (error) => {
  const status = error?.status || error?.httpStatus;
  const code = error?.code;
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  return ["EAI_AGAIN", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "ECONNREFUSED"].includes(code);
};

const sendDmWithRetry = async (user, payloadFactory, maxAttempts = 3) => {
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      await user.send(payloadFactory());
      return;
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts - 1 || !isTemporaryDmFailure(error)) {
        throw error;
      }
      await sleep(config.dmBotRetryBaseMs * 2 ** attempt);
    }
  }

  throw lastError;
};

const sendNextDmBotBatchConfirmation = async (job, channel) => {
  const nextChunkIndex = job.chunkIndex + 1;
  if (nextChunkIndex >= job.totalChunks || !channel || !channel.isTextBased()) return;

  const nextJob = {
    ...job,
    id: createRuntimeId(),
    chunkIndex: nextChunkIndex,
    createdAt: Date.now()
  };
  delete nextJob.timeout;
  storeDmBotJob(nextJob);

  const nextTargets = getDmBotChunkTargetIds(nextJob);
  await channel
    .send(
      withBrandAssets({
        embeds: [createDmBotPreviewEmbed(nextJob, nextTargets)],
        components: [createDmBotConfirmRow(nextJob.id)]
      })
    )
    .catch((error) => console.error("Failed to post next /dmbot batch:", error));
};

const runDmBotBroadcast = async (job, channel, confirmedById) => {
  const targetIds = getDmBotChunkTargetIds(job);
  const startedAt = Date.now();
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  const guild = await getClient()
    .guilds.fetch(job.guildId)
    .catch(() => null);
  if (!guild) return;

  for (let index = 0; index < targetIds.length; index += 1) {
    const userId = targetIds[index];
    const member = await guild.members.fetch(userId).catch(() => null);

    if (
      !member ||
      member.user.bot ||
      !member.roles.cache.has(job.roleId) ||
      job.excludedRoleIds.some((roleId) => member.roles.cache.has(roleId))
    ) {
      skipped += 1;
    } else {
      try {
        await sendDmWithRetry(member.user, () => createDmBotDmPayload(job, member.id));
        sent += 1;
      } catch (error) {
        failed += 1;
        console.error(`/dmbot failed for ${member.user.tag} (${member.id}):`, error);
      }
    }

    if (index < targetIds.length - 1) {
      await sleep(config.dmBotDelayMs);
    }
  }

  const confirmer = await fetchUserSafe(confirmedById);
  const finishedEmbed = createCoolEmbed({
    user: confirmer,
    title: "DM Broadcast Batch Complete",
    description: `Batch **${job.chunkIndex + 1}/${job.totalChunks}** finished.`,
    color: failed ? COLORS.warning : COLORS.success,
    thumbnail: config.rulesThumbnailUrl,
    fields: [
      { name: "Total In Batch", value: `${targetIds.length}`, inline: true },
      { name: "Sent", value: `${sent}`, inline: true },
      { name: "Failed", value: `${failed}`, inline: true },
      { name: "Skipped", value: `${skipped}`, inline: true },
      { name: "Duration", value: formatDurationShort(Date.now() - startedAt), inline: true },
      { name: "Confirmed By", value: `<@${confirmedById}>`, inline: true }
    ]
  });

  if (channel && channel.isTextBased()) {
    await channel.send(withBrandAssets({ embeds: [finishedEmbed] })).catch(() => null);
  }

  await sendActionLog({
    guild,
    executor: confirmer,
    type: failed ? "warning" : "moderation",
    title: "DM Broadcast Batch Complete",
    description: `/dmbot batch ${job.chunkIndex + 1}/${job.totalChunks} completed.`,
    fields: [
      { name: "Target Role", value: `<@&${job.roleId}>`, inline: true },
      { name: "Sent", value: `${sent}`, inline: true },
      { name: "Failed", value: `${failed}`, inline: true },
      { name: "Skipped", value: `${skipped}`, inline: true },
      { name: "Confirmed By", value: `<@${confirmedById}>`, inline: true }
    ]
  });

  await sendNextDmBotBatchConfirmation(job, channel);
};

module.exports = {
  pendingDmBotJobs,
  createApplyNowRow,
  createJoinBackRow,
  createDmBotConfirmRow,
  getDmBotChunkTargetIds,
  createDmBotPreviewEmbed,
  createDmBotMessageEmbed,
  createDmBotDmPayload,
  storeDmBotJob,
  consumeDmBotJob,
  collectDmBotTargets,
  isTemporaryDmFailure,
  sendDmWithRetry,
  sendNextDmBotBatchConfirmation,
  runDmBotBroadcast
};
