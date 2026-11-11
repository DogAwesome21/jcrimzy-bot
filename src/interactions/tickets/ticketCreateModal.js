"use strict";

const { ChannelType, PermissionFlagsBits, MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const {
  buildFallbackTicketChannelName,
  buildTicketChannelName,
  createTicketButtons
} = require("../../features/tickets/tickets");
const { resolveTicketRoles } = require("../../features/tickets/ticketRoles");
const { saveTicketState, ticketState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { timestampNow } = require("../../utils/time");
const { COLORS } = require("../../constants/colors");

module.exports = {
  id: "ticket:modal:",
  matches: (interaction) =>
    interaction.isModalSubmit() && interaction.customId.startsWith("ticket:modal:"),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Tickets can only be opened in a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const selectedType = interaction.customId.replace("ticket:modal:", "");
    const selectedConfig = config.ticketTypeConfig[selectedType];
    if (!selectedConfig) {
      await interaction.reply({
        content: "Invalid ticket type.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const guild = interaction.guild;
      const botMember = guild.members.me || (await guild.members.fetchMe());
      const ticketNumber = ticketState.nextTicketNumber;
      const reason = interaction.fields.getTextInputValue("ticket:reason");

      const ticketRoles = await resolveTicketRoles(guild, selectedType);

      const channelCreateOptions = {
        type: ChannelType.GuildText,
        parent: selectedConfig.categoryId,
        topic: `ticketNumber=${ticketNumber} | openedBy=${interaction.user.id} | type=${selectedType} | openedAt=${timestampNow()}`,
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks
            ]
          },
          ...ticketRoles.access.map((roleId) => ({
            id: roleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageMessages,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks
            ]
          })),
          {
            id: botMember.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.ManageMessages,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks
            ]
          }
        ]
      };

      let ticketChannel;
      try {
        ticketChannel = await guild.channels.create({
          name: buildTicketChannelName(interaction.user.username, ticketNumber),
          ...channelCreateOptions
        });
      } catch {
        ticketChannel = await guild.channels.create({
          name: buildFallbackTicketChannelName(interaction.user.username, ticketNumber),
          ...channelCreateOptions
        });
      }

      ticketState.nextTicketNumber += 1;
      ticketState.tickets[ticketChannel.id] = {
        ticketNumber,
        ticketType: selectedType,
        openedBy: interaction.user.id,
        openedAt: timestampNow(),
        claimedBy: null
      };
      saveTicketState(ticketState);

      const ticketEmbed = createCoolEmbed({
        title: `${selectedConfig.label} Ticket #${ticketNumber}`,
        description:
          "Please do not spam ping staff.\nA response can take a few hours depending on availability.",
        color: COLORS.brand,
        thumbnail: config.rulesThumbnailUrl,
        fields: [
          { name: "Opened By", value: `<@${interaction.user.id}>`, inline: true },
          { name: "Type", value: selectedConfig.label, inline: true },
          { name: "Reason", value: reason }
        ]
      });

      await ticketChannel.send(
        withBrandAssets({
          content: `<@${interaction.user.id}> <@&${ticketRoles.ping}>`,
          embeds: [ticketEmbed],
          components: [createTicketButtons()],
          allowedMentions: {
            users: [interaction.user.id],
            roles: [ticketRoles.ping]
          }
        })
      );

      await interaction.editReply({
        content: `Your ${selectedConfig.label.toLowerCase()} ticket is ready: ${ticketChannel}`
      });
    } catch (error) {
      console.error("Failed to create ticket:", error);
      await interaction.editReply({
        content:
          "I couldn't create the ticket. Check category IDs and bot permissions, then try again."
      });
    }
    return;
  }
};
