"use strict";

const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");
const { sendActionLog } = require("../../services/actionLog");
const { addSudoRoleId, removeSudoRoleId } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");

const data = new SlashCommandBuilder()
  .setName("sudo")
  .setDescription("Manage sudo roles that bypass bot role restrictions.")
  .setDefaultMemberPermissions(null)
  .addSubcommand((sub) =>
    sub
      .setName("role")
      .setDescription("List, add, or remove roles from the sudo list.")
      .addStringOption((option) =>
        option
          .setName("action")
          .setDescription("Whether to list, add, or remove a sudo role")
          .setRequired(true)
          .addChoices(
            { name: "list", value: "list" },
            { name: "add", value: "add" },
            { name: "remove", value: "remove" }
          )
      )
      .addRoleOption((option) =>
        option
          .setName("role")
          .setDescription("Role to add or remove (required for add/remove)")
          .setRequired(false)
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

    const action = interaction.options.getString("action", true);
    const role = interaction.options.getRole("role");

    if (action === "list") {
      const sudoIds = config.sudoRoleIds;
      const lines = sudoIds.length
        ? sudoIds.map((roleId, index) => {
            const exists = interaction.guild.roles.cache.has(roleId);
            return `${index + 1}. ${exists ? `<@&${roleId}>` : "Deleted/Missing Role"} (\`${roleId}\`)`;
          })
        : ["No sudo roles are currently configured."];

      await interaction.reply({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: `Sudo Roles (${sudoIds.length})`,
            description: lines.join("\n"),
            color: COLORS.brand,
            thumbnail: config.rulesThumbnailUrl
          })
        ],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!role) {
      await interaction.reply({
        content: `You must select a **role** when using **${action}**.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (action === "add") {
      if (role.id === interaction.guild.roles.everyone.id || role.managed) {
        await interaction.reply({
          content: "That role cannot be added as a sudo role.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (config.sudoRoleIds.includes(role.id)) {
        await interaction.reply({
          content: `<@&${role.id}> is already on the sudo list.`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const updated = addSudoRoleId(role.id);

      await interaction.reply({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "Sudo Role Added",
            description: `<@&${role.id}> can now bypass bot role restrictions.`,
            color: COLORS.success,
            thumbnail: config.rulesThumbnailUrl,
            fields: [{ name: "Total Sudo Roles", value: `${updated.length}`, inline: true }]
          })
        ],
        flags: MessageFlags.Ephemeral
      });

      await sendActionLog({
        executor: interaction.user,
        type: "security",
        guild: interaction.guild,
        title: "Sudo Role Added",
        description: `<@${interaction.user.id}> added <@&${role.id}> to the sudo list.`,
        fields: [
          { name: "Role", value: `<@&${role.id}> \`${role.id}\``, inline: true },
          { name: "Total Sudo Roles", value: `${updated.length}`, inline: true }
        ]
      });
      return;
    }

    if (action === "remove") {
      if (!config.sudoRoleIds.includes(role.id)) {
        await interaction.reply({
          content: `<@&${role.id}> is not on the sudo list.`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const updated = removeSudoRoleId(role.id);

      await interaction.reply({
        embeds: [
          createCoolEmbed({
            user: interaction.user,
            title: "Sudo Role Removed",
            description: `<@&${role.id}> was removed from the sudo list.`,
            color: COLORS.warning,
            thumbnail: config.rulesThumbnailUrl,
            fields: [{ name: "Remaining Sudo Roles", value: `${updated.length}`, inline: true }]
          })
        ],
        flags: MessageFlags.Ephemeral
      });

      await sendActionLog({
        executor: interaction.user,
        type: "security",
        guild: interaction.guild,
        title: "Sudo Role Removed",
        description: `<@${interaction.user.id}> removed <@&${role.id}> from the sudo list.`,
        fields: [
          { name: "Role", value: `<@&${role.id}> \`${role.id}\``, inline: true },
          { name: "Remaining Sudo Roles", value: `${updated.length}`, inline: true }
        ]
      });
    }
  }
};
