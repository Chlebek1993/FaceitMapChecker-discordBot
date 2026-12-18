import {
  ApplicationIntegrationType,
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";

export const configCommand = new SlashCommandBuilder()
  .setName("config")
  .setDescription("Ustawia kanał tekstowy do wysyłania analiz meczów FACEIT.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setIntegrationTypes([ApplicationIntegrationType.GuildInstall])
  .setContexts([InteractionContextType.Guild])
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Kanał tekstowy, na który bot ma wysyłać analizy")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)
  );

export const linkCommand = new SlashCommandBuilder()
  .setName("link")
  .setDescription("Łączy Twoje konto Discord z nickiem FACEIT i generuje token do wtyczki.")
  .setIntegrationTypes([
    ApplicationIntegrationType.GuildInstall,
    ApplicationIntegrationType.UserInstall,
  ])
  .setContexts([
    InteractionContextType.Guild,
    InteractionContextType.BotDM,
    InteractionContextType.PrivateChannel,
  ])
  .addStringOption((option) =>
    option
      .setName("faceit_nick")
      .setDescription("Twój dokładny nick na FACEIT")
      .setMinLength(1)
      .setMaxLength(64)
      .setRequired(true)
  );

export const helpCommand = new SlashCommandBuilder()
  .setName("help")
  .setDescription("Pokazuje instrukcję pobrania, instalacji wtyczki i parowania konta.")
  .setIntegrationTypes([
    ApplicationIntegrationType.GuildInstall,
    ApplicationIntegrationType.UserInstall,
  ])
  .setContexts([
    InteractionContextType.Guild,
    InteractionContextType.BotDM,
    InteractionContextType.PrivateChannel,
  ]);

export const slashCommands = [
  configCommand.toJSON(),
  linkCommand.toJSON(),
  helpCommand.toJSON(),
];

export function getGuildSlashCommands() {
  return slashCommands.map(({ integration_types, contexts, ...rest }) => rest);
}

/**
 * Registers slash commands via Discord Application API (globally or per guild).
 * Global registration enables both GuildInstall and UserInstall contexts.
 */
export async function registerSlashCommands(client, { guildId = null } = {}) {
  if (!client?.application) {
    throw new Error("Klient Discord nie jest gotowy do rejestracji komend.");
  }

  if (guildId) {
    const result = await client.application.commands.set(
      getGuildSlashCommands(),
      guildId
    );
    console.log(`[Discord] Zarejestrowano ${result.size} komend(y) dla serwera ${guildId}.`);
    return result;
  }

  const result = await client.application.commands.set(slashCommands);
  console.log(
    `[Discord] Zarejestrowano globalnie ${result.size} komend(y): /config, /link, /help (w tym User-Install).`
  );
  return result;
}
