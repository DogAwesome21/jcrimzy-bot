"use strict";

const { fetchUserSafe, userIdFromMention } = require("../../utils/discord");
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder
} = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { saveTicketState, ticketState } = require("../../services/storage");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

const pendingCloseReasons = new Map();

const sanitizeTicketUsername = (username) =>
  username
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 20) || "user";

const buildTicketChannelName = (username, ticketNumber) =>
  `🔵(${sanitizeTicketUsername(username)})-ticket(${ticketNumber}`;

const buildFallbackTicketChannelName = (username, ticketNumber) =>
  `ticket-${sanitizeTicketUsername(username)}-${ticketNumber}`;

const createTicketButtons = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket:claim")
      .setLabel("Claim Ticket")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("ticket:close-request")
      .setLabel("Close Ticket")
      .setStyle(ButtonStyle.Danger)
  );

const fetchAllMessages = async (channel) => {
  const allMessages = [];
  let before;

  while (true) {
    const options = { limit: 100 };
    if (before) options.before = before;

    const batch = await channel.messages.fetch(options);
    if (!batch.size) break;

    allMessages.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }

  return allMessages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
};

const buildTranscriptText = async (channel) => {
  const messages = await fetchAllMessages(channel);
  const lines = messages.map((message) => {
    const timestamp = new Date(message.createdTimestamp).toISOString();
    const author = `${message.author.tag} (${message.author.id})`;
    const content = message.content || "[No text content]";
    const attachments = message.attachments.size
      ? ` | Attachments: ${message.attachments.map((a) => a.url).join(", ")}`
      : "";
    return `[${timestamp}] ${author}: ${content}${attachments}`;
  });

  return lines.join("\n");
};

const createTicketPanel = () => {
  const embed = new EmbedBuilder()
    .setColor(COLORS.brand)
    .setTitle("🎫 Ticket Center")
    .setThumbnail(config.rulesThumbnailUrl)
    .setDescription(
      [
        "Need help from staff? Use the dropdown below to open a ticket.",
        "",
        "Available ticket types:",
        "• Support",
        "• Report",
        "• Appeal",
        "• Partnership",
        "• Kill Ticket",
        "",
        "Please include clear details so we can help faster."
      ].join("\n")
    )
    .setFooter({ text: "Jcrimzy Events Tickets" });

  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("ticket:create")
      .setPlaceholder("Choose a ticket type...")
      .addOptions(
        { label: "Support", value: "support", description: "Get help from staff." },
        { label: "Report", value: "report", description: "Report a user or issue." },
        { label: "Appeal", value: "appeal", description: "Appeal a punishment." },
        {
          label: "Partnership",
          value: "partnership",
          description: "Request a partnership."
        },
        {
          label: "Kill Ticket",
          value: "kill_ticket",
          description: "Open a kill ticket request."
        }
      )
  );

  return { embed, row };
};

const createCloseConfirmation = (requesterId, reason) => ({
  embed: new EmbedBuilder()
    .setColor(COLORS.brand)
    .setTitle("Close Ticket Confirmation")
    .setDescription(
      `Close requested by <@${requesterId}>.\n\n**Reason:** ${reason}\nA staff team member must confirm closure.`
    ),
  row: new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket:close-confirm")
      .setLabel("Confirm Close")
      .setStyle(ButtonStyle.Danger)
  )
});

const closeTicket = async (
  ticketChannel,
  reason,
  closedBy = "Auto-closed — user left the server"
) => {
  const guild = ticketChannel.guild;
  const ticketMeta = ticketState.tickets[ticketChannel.id] || {};
  const ticketNumber = ticketMeta.ticketNumber || "Unknown";
  const openedBy = ticketMeta.openedBy ? `<@${ticketMeta.openedBy}>` : "Unknown";
  const claimedBy = ticketMeta.claimedBy ? `<@${ticketMeta.claimedBy}>` : "Not claimed";
  const openedAtMs = ticketMeta.openedAt ? new Date(ticketMeta.openedAt).getTime() : null;
  const openedAt = openedAtMs ? `<t:${Math.floor(openedAtMs / 1000)}:F>` : "Unknown";

  let transcriptUrl = "Unavailable";

  try {
    const transcriptText = await buildTranscriptText(ticketChannel);
    const transcriptAttachment = new AttachmentBuilder(
      Buffer.from(transcriptText || "No messages found.", "utf8"),
      { name: `ticket-${ticketNumber}-transcript.txt` }
    );

    const transcriptsChannel = await guild.channels.fetch(config.transcriptChannelId);
    if (transcriptsChannel && transcriptsChannel.isTextBased()) {
      const transcriptMessage = await transcriptsChannel.send({
        content: `Transcript for ticket #${ticketNumber}`,
        files: [transcriptAttachment]
      });
      transcriptUrl = transcriptMessage.attachments.first()?.url || transcriptMessage.url;

      const closer = await fetchUserSafe(userIdFromMention(closedBy));
      await transcriptsChannel.send(
        withBrandAssets({
          embeds: [
            createCoolEmbed({
              user: closer,
              title: "Ticket Closed",
              description: "A ticket was closed and logged.",
              color: COLORS.brand,
              fields: [
                { name: "Ticket Number", value: `#${ticketNumber}`, inline: true },
                { name: "Opened By", value: openedBy, inline: true },
                { name: "Closed By", value: closedBy, inline: true },
                { name: "Claimed By", value: claimedBy, inline: true },
                { name: "Opened At", value: openedAt, inline: true },
                { name: "Close Reason", value: reason || "No reason provided", inline: false },
                { name: "Transcript", value: `[Open Transcript](${transcriptUrl})`, inline: false }
              ]
            })
          ]
        })
      );
    }
  } catch (error) {
    console.error(`Failed to log transcript for ticket #${ticketNumber}:`, error);
  }

  delete ticketState.tickets[ticketChannel.id];
  saveTicketState(ticketState);

  try {
    await ticketChannel.delete(reason || "Ticket closed");
  } catch (error) {
    console.error(`Failed to delete ticket #${ticketNumber}:`, error);
  }
};

module.exports = {
  pendingCloseReasons,
  sanitizeTicketUsername,
  buildTicketChannelName,
  buildFallbackTicketChannelName,
  createTicketButtons,
  fetchAllMessages,
  buildTranscriptText,
  createTicketPanel,
  createCloseConfirmation,
  closeTicket
};
