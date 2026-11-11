"use strict";

const { MessageFlags } = require("discord.js");
const config = require("../config");
const { gamblingModule } = require("./gambling");
const { memberHasRole } = require("../utils/discord");

const ACCESS = {
  owner: {
    roleId: () => config.ownerRoleId,
    message: "You need the owner role to use this command."
  },
  staff: {
    roleId: () => config.staffRoleId,
    message: "You need the staff team role to use this command."
  }
};

const canReply = (interaction) => !interaction.replied && !interaction.deferred;

const replyWithError = async (interaction, content, logger = console) => {
  try {
    if (interaction.deferred && !interaction.replied) await interaction.editReply({ content });
    else if (interaction.replied)
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
  } catch (error) {
    logger.error("Could not send the error response to the user:", error);
  }
};

const delegateToGambling = async (method, interaction, failureMessage, label) => {
  try {
    const handled = await gamblingModule[method](interaction);
    return Boolean(handled);
  } catch (error) {
    console.error(`${label} failed:`, error);
    if (canReply(interaction)) {
      await interaction
        .reply({ content: failureMessage, flags: MessageFlags.Ephemeral })
        .catch(() => null);
    }
    return true;
  }
};

const handleChatInput = async (client, interaction) => {
  if (
    await delegateToGambling(
      "handleChatInput",
      interaction,
      "An internal error occurred while running that gambling command.",
      "Gambling command handler"
    )
  ) {
    return;
  }

  const command = client.commands && client.commands.get(interaction.commandName);
  if (!command) {
    console.warn(`No handler registered for /${interaction.commandName}.`);
    return;
  }

  if (command.access) {
    const rule = ACCESS[command.access];
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "This command can only be used inside a server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }
    if (!memberHasRole(interaction, rule.roleId())) {
      await interaction.reply({ content: rule.message, flags: MessageFlags.Ephemeral });
      return;
    }
  }

  await command.execute(interaction);
};

const handleComponent = async (client, interaction) => {
  if (interaction.isModalSubmit()) {
    if (
      await delegateToGambling(
        "handleModal",
        interaction,
        "An internal error occurred while processing that modal.",
        "Gambling modal handler"
      )
    ) {
      return;
    }
  }

  if (interaction.isButton()) {
    if (
      await delegateToGambling(
        "handleButton",
        interaction,
        "An internal error occurred while processing that interaction.",
        "Gambling button handler"
      )
    ) {
      return;
    }
  }

  const handler = (client.interactionHandlers || []).find((candidate) =>
    candidate.matches(interaction)
  );
  if (handler) await handler.execute(interaction);
};

const routeInteraction = async (client, interaction) => {
  try {
    if (interaction.isChatInputCommand()) await handleChatInput(client, interaction);
    else await handleComponent(client, interaction);
  } catch (error) {
    const label = interaction.isChatInputCommand?.()
      ? `/${interaction.commandName}`
      : `component ${interaction.customId || interaction.type}`;
    console.error(`Interaction ${label} failed:`, error);
    await replyWithError(
      interaction,
      "Something went wrong while handling that. Please try again."
    );
  }
};

module.exports = { routeInteraction, handleChatInput, handleComponent, replyWithError };
