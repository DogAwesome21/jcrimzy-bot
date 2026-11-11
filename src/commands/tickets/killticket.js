"use strict";

const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { COLORS } = require("../../constants/colors");
const config = require("../../config/index");
const { sendActionLog } = require("../../services/actionLog");
const { ticketState } = require("../../services/storage");
const { memberHasRole } = require("../../utils/discord");
const { createCoolEmbed } = require("../../utils/embeds");

const data = new SlashCommandBuilder()
  .setName("killticket")
  .setDescription("Mark the current kill ticket as approved, denied or under review")
  .addSubcommand((subcommand) =>
    subcommand.setName("approve").setDescription("Approve this kill ticket (green circle)")
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("deny")
      .setDescription("Deny this kill ticket (red circle)")
      .addStringOption((option) =>
        option
          .setName("reason")
          .setDescription("Optional reason shown in the denial message")
          .setRequired(false)
          .setMaxLength(1000)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("review")
      .setDescription("Mark this kill ticket as under review (yellow circle)")
  );

const decisions = {
  approve: {
    circle: "🟢",
    label: "approved",
    color: COLORS.success,
    title: "Kill Ticket Approved",
    description:
      "Your kill ticket has been **approved** by the staff team. Thank you for your patience."
  },
  deny: {
    circle: "🔴",
    label: "denied",
    color: COLORS.danger,
    title: "Kill Ticket Denied",
    description: "Your kill ticket has been **denied** by the staff team."
  },
  review: {
    circle: "🟡",
    label: "under review",
    color: COLORS.warning,
    title: "Kill Ticket Under Review",
    description:
      "Please wait while staff further reviews this kill ticket. Answer all questions truthfully to increase your chance of acceptance."
  }
};

const circlePattern = /^(?:🔵|🔴|🟢|🟡)/u;

module.exports = {
  data,
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "This command can only be used in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!memberHasRole(interaction, config.ownerRoleId)) {
      await interaction.reply({
        content: `Only the owner (<@${config.killTicketOwnerUserId}>) can use this command.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const ticketChannel = interaction.channel;
    if (
      !ticketChannel ||
      ticketChannel.parentId !== config.ticketTypeConfig.kill_ticket.categoryId
    ) {
      await interaction.reply({
        content: "This command can only be used inside a kill ticket channel.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();
    const decision = decisions[subcommand];
    const baseName = ticketChannel.name.replace(circlePattern, "");
    const newName = `${decision.circle}${baseName}`.slice(0, 100);

    if (ticketChannel.name === newName) {
      await interaction.reply({
        content: `This kill ticket is already marked as ${decision.label}.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const openerId = ticketState.tickets[ticketChannel.id]?.openedBy || null;
    const fields = [{ name: "Staff", value: `<@${interaction.user.id}>`, inline: true }];
    const reason =
      subcommand === "deny" ? (interaction.options.getString("reason") || "").trim() : "";
    if (reason) fields.push({ name: "Reason", value: reason.slice(0, 1024) });

    try {
      await ticketChannel.send({
        content: openerId ? `<@${openerId}>` : undefined,
        embeds: [
          createCoolEmbed({
            color: decision.color,
            title: decision.title,
            description: decision.description,
            fields,
            user: interaction.user
          })
        ],
        allowedMentions: openerId ? { users: [openerId] } : { parse: [] }
      });
    } catch (error) {
      console.error("Failed to send /killticket message:", error);
      await interaction.editReply({
        content: "I couldn't send the message in this channel. Check my permissions."
      });
      return;
    }

    const renameResult = await Promise.race([
      ticketChannel
        .setName(newName, `Kill ticket ${decision.label} by ${interaction.user.tag}`)
        .then(
          () => "renamed",
          (error) => {
            console.error("Failed to rename kill ticket channel:", error);
            return "failed";
          }
        ),
      new Promise((resolve) => setTimeout(() => resolve("delayed"), 8000))
    ]);

    await sendActionLog({
      guild: interaction.guild,
      executor: interaction.user,
      type: "moderation",
      title: "Kill Ticket Decision",
      description: `<@${interaction.user.id}> marked ${ticketChannel} as **${decision.label}**.`,
      color: decision.color
    });

    const replies = {
      renamed: `Kill ticket marked as ${decision.label}.`,
      failed:
        "Message sent, but I couldn't rename the channel. Check that I have the Manage Channels permission.",
      delayed:
        "Message sent. Discord only allows 2 channel renames per 10 minutes, so the new name will apply automatically once that limit resets."
    };
    await interaction.editReply({ content: replies[renameResult] });
  }
};
