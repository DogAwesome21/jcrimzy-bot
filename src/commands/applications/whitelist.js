"use strict";

const { AttachmentBuilder, SlashCommandBuilder, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const { createWhitelistFromSheet } = require("../../features/applications/minecraftWhitelist");
const { sendActionLog } = require("../../services/actionLog");
const { createCoolEmbed } = require("../../utils/embeds");
const { truncateForEmbed } = require("../../utils/text");

const INCLUDE_LABELS = {
  all: "Every row in sheet",
  accepted: "Accepted only",
  not_denied: "All except Denied"
};

const data = new SlashCommandBuilder()
  .setName("whitelist")
  .setDescription("Build a Minecraft whitelist.json file from a Google Sheet and extra usernames.")
  .setDefaultMemberPermissions(null)
  .addStringOption((option) =>
    option
      .setName("sheet")
      .setDescription("Google Sheet link or ID")
      .setRequired(true)
      .setMaxLength(500)
  )
  .addStringOption((option) =>
    option
      .setName("extra")
      .setDescription("Extra Minecraft usernames separated by commas (e.g. Notch, Jeb_)")
      .setRequired(false)
      .setMaxLength(1500)
  )
  .addStringOption((option) =>
    option
      .setName("include")
      .setDescription("Which sheet rows to include (defaults to Accepted only)")
      .setRequired(false)
      .addChoices(
        { name: "Accepted only", value: "accepted" },
        { name: "Every row in sheet", value: "all" },
        { name: "All except Denied", value: "not_denied" }
      )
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

    const sheetInput = interaction.options.getString("sheet", true);
    const extraRaw = interaction.options.getString("extra") || "";
    const includeMode = interaction.options.getString("include") || "accepted";

    let result;
    try {
      result = await createWhitelistFromSheet({ sheetInput, includeMode, extraRaw });
    } catch (error) {
      await interaction.editReply(
        withBrandAssets({
          embeds: [
            createCoolEmbed({
              user: interaction.user,
              title: "Could Not Build Whitelist",
              description: error.message || "Failed to generate whitelist.json.",
              color: COLORS.danger,
              thumbnail: config.rulesThumbnailUrl
            })
          ]
        })
      );
      return;
    }

    if (!result.entries.length) {
      await interaction.editReply(
        withBrandAssets({
          embeds: [
            createCoolEmbed({
              user: interaction.user,
              title: "No Valid Minecraft Accounts Found",
              description: "No valid Minecraft usernames could be resolved into a whitelist file.",
              color: COLORS.warning,
              thumbnail: config.rulesThumbnailUrl,
              fields: [
                { name: "Sheet Filter", value: INCLUDE_LABELS[includeMode], inline: true },
                { name: "From Sheet", value: `${result.sheetUsernamesCount}`, inline: true },
                { name: "Extra Input", value: `${result.extraUsernamesCount}`, inline: true },
                ...(result.notFound.length
                  ? [
                      {
                        name: "Not Found on Mojang",
                        value: truncateForEmbed(result.notFound.join(", "), 1000),
                        inline: false
                      }
                    ]
                  : []),
                ...(result.invalid.length
                  ? [
                      {
                        name: "Invalid Usernames",
                        value: truncateForEmbed(result.invalid.join(", "), 1000),
                        inline: false
                      }
                    ]
                  : [])
              ]
            })
          ]
        })
      );
      return;
    }

    const attachment = new AttachmentBuilder(Buffer.from(result.jsonText, "utf8"), {
      name: "whitelist.json"
    });
    const hasWarnings = result.notFound.length > 0 || result.invalid.length > 0;

    const embed = createCoolEmbed({
      user: interaction.user,
      title: "Minecraft Whitelist Ready",
      description: `Generated \`whitelist.json\` with **${result.entries.length}** Minecraft account${result.entries.length === 1 ? "" : "s"}.`,
      color: hasWarnings ? COLORS.warning : COLORS.success,
      thumbnail: config.rulesThumbnailUrl,
      fields: [
        { name: "Sheet Filter", value: INCLUDE_LABELS[includeMode], inline: true },
        { name: "From Sheet", value: `${result.sheetUsernamesCount}`, inline: true },
        { name: "Extra Added", value: `${result.extraUsernamesCount}`, inline: true },
        { name: "Whitelisted", value: `${result.entries.length}`, inline: true },
        { name: "Not Found", value: `${result.notFound.length}`, inline: true },
        { name: "Invalid Format", value: `${result.invalid.length}`, inline: true }
      ]
    });

    if (result.notFound.length) {
      embed.addFields({
        name: "Not Found on Mojang",
        value: truncateForEmbed(result.notFound.join(", "), 1000),
        inline: false
      });
    }
    if (result.invalid.length) {
      embed.addFields({
        name: "Invalid Usernames",
        value: truncateForEmbed(result.invalid.join(", "), 1000),
        inline: false
      });
    }

    await interaction.editReply(
      withBrandAssets({
        embeds: [embed],
        files: [attachment]
      })
    );

    await sendActionLog({
      guild: interaction.guild,
      executor: interaction.user,
      type: hasWarnings ? "warning" : "info",
      title: "Minecraft Whitelist Generated",
      description: `/whitelist used by <@${interaction.user.id}>`,
      fields: [
        { name: "Filter", value: INCLUDE_LABELS[includeMode], inline: true },
        { name: "Whitelisted", value: `${result.entries.length}`, inline: true },
        { name: "Not Found / Invalid", value: `${result.notFound.length} / ${result.invalid.length}`, inline: true }
      ]
    });
  }
};
