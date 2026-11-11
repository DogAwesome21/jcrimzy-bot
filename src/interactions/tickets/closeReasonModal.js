"use strict";

const { MessageFlags } = require("discord.js");
const { withBrandAssets } = require("../../../brand-assets");
const { resolveTicketRoles, ticketTypeOf } = require("../../features/tickets/ticketRoles");
const { createCloseConfirmation, pendingCloseReasons } = require("../../features/tickets/tickets");

module.exports = {
  id: "ticket:close-reason-modal",
  matches: (interaction) =>
    interaction.isModalSubmit() && interaction.customId === "ticket:close-reason-modal",
  async execute(interaction) {
    if (!interaction.inGuild()) return;

    const reason = interaction.fields.getTextInputValue("ticket:close-reason").trim();
    if (!reason) {
      await interaction.reply({
        content: "You must provide a reason for closing the ticket.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    pendingCloseReasons.set(interaction.channelId, {
      reason,
      requestedBy: interaction.user.id
    });

    const closePrompt = createCloseConfirmation(interaction.user.id, reason);

    await interaction.reply({
      content: "Close request sent. Waiting for staff confirmation.",
      flags: MessageFlags.Ephemeral
    });

    const { ping } = await resolveTicketRoles(
      interaction.guild,
      ticketTypeOf(interaction.channelId)
    );
    await interaction.channel.send(
      withBrandAssets({
        content: `<@&${ping}>`,
        embeds: [closePrompt.embed],
        components: [closePrompt.row],
        allowedMentions: { roles: [ping] }
      })
    );
    return;
  }
};
