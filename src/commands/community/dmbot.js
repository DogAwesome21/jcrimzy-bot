"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const {
  collectDmBotTargets,
  createDmBotConfirmRow,
  createDmBotPreviewEmbed,
  getDmBotChunkTargetIds,
  storeDmBotJob
} = require("../../features/dmbot/dmbot");
const { createCoolEmbed } = require("../../utils/embeds");
const { createRuntimeId } = require("../../utils/text");
const { COLORS } = require("../../constants/colors");

const data = new SlashCommandBuilder()
  .setName("dmbot")
  .setDescription("Send a controlled embed DM broadcast to members with a role.")
  .setDefaultMemberPermissions(null)
  .addRoleOption((option) =>
    option
      .setName("role")
      .setDescription("Members with this role will be targeted")
      .setRequired(true)
  )
  .addStringOption((option) =>
    option
      .setName("message")
      .setDescription("DM embed message")
      .setRequired(true)
      .setMaxLength(3000)
  )
  .addStringOption((option) =>
    option
      .setName("ping")
      .setDescription("Whether to mention the user above the embed")
      .setRequired(true)
      .addChoices({ name: "Ping", value: "ping" }, { name: "No Ping", value: "noping" })
  );

for (let index = 1; index <= 5; index += 1) {
  data.addRoleOption((option) =>
    option
      .setName(`not-in-${index}`)
      .setDescription(`Skip members with this role (${index}/5)`)
      .setRequired(false)
  );
}

data
  .addStringOption((option) =>
    option
      .setName("title")
      .setDescription("Optional embed title")
      .setRequired(false)
      .setMaxLength(256)
  )
  .addStringOption((option) =>
    option
      .setName("footer")
      .setDescription("Optional embed footer")
      .setRequired(false)
      .setMaxLength(512)
  )
  .addBooleanOption((option) =>
    option
      .setName("dry-run")
      .setDescription("Preview and log targets without sending DMs")
      .setRequired(false)
  );

module.exports = {
  data,
  access: "owner",
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Use this command in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply();

    const role = interaction.options.getRole("role", true);
    const messageText = interaction.options.getString("message", true);
    const pingMode = interaction.options.getString("ping", true);
    const title = interaction.options.getString("title");
    const footer = interaction.options.getString("footer");
    const dryRun = interaction.options.getBoolean("dry-run") || false;
    const excludedRoleIds = [];

    for (let index = 1; index <= 5; index += 1) {
      const excludedRole = interaction.options.getRole(`not-in-${index}`);
      if (excludedRole && !excludedRoleIds.includes(excludedRole.id)) {
        excludedRoleIds.push(excludedRole.id);
      }
    }

    const targetIds = await collectDmBotTargets(interaction.guild, role.id, excludedRoleIds);
    const job = {
      id: createRuntimeId(),
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      createdById: interaction.user.id,
      roleId: role.id,
      excludedRoleIds,
      title,
      footer,
      message: messageText,
      ping: pingMode === "ping",
      targetIds,
      chunkIndex: 0,
      totalChunks: Math.max(1, Math.ceil(targetIds.length / config.dmBotMaxTargets)),
      createdAt: Date.now()
    };

    const firstBatchTargets = getDmBotChunkTargetIds(job);

    if (!targetIds.length) {
      await interaction.editReply({
        embeds: [
          createCoolEmbed({
            title: "No DM Targets Found",
            description: "No non-bot members matched that role/filter setup.",
            color: COLORS.warning,
            thumbnail: config.rulesThumbnailUrl,
            fields: [
              { name: "Target Role", value: `<@&${role.id}>`, inline: true },
              {
                name: "Not In Roles",
                value: excludedRoleIds.length
                  ? excludedRoleIds.map((roleId) => `<@&${roleId}>`).join(", ")
                  : "None",
                inline: true
              }
            ]
          })
        ]
      });
      return;
    }

    if (dryRun) {
      console.log(
        `[dmbot dry-run] ${interaction.user.tag} would DM ${targetIds.length} users: ${targetIds.join(",")}`
      );
      await interaction.editReply({
        embeds: [createDmBotPreviewEmbed(job, firstBatchTargets, { dryRun: true })]
      });
      return;
    }

    storeDmBotJob(job);

    await interaction.editReply(
      withBrandAssets({
        embeds: [createDmBotPreviewEmbed(job, firstBatchTargets)],
        components: [createDmBotConfirmRow(job.id)]
      })
    );
    return;
  }
};
