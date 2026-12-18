import {
  ApplicationIntegrationType,
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";

const USER_AND_GUILD_INTEGRATIONS = [
  ApplicationIntegrationType.GuildInstall,
  ApplicationIntegrationType.UserInstall,
];

const ALL_INTERACTION_CONTEXTS = [
  InteractionContextType.Guild,
  InteractionContextType.BotDM,
  InteractionContextType.PrivateChannel,
];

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
  .setDescription("Łączy Twoje konto Discord z nickiem FACEIT i włącza auto-analizę.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS)
  .addStringOption((option) =>
    option
      .setName("faceit_nick")
      .setDescription("Twój dokładny nick na FACEIT")
      .setMinLength(1)
      .setMaxLength(64)
      .setRequired(true)
  );

export const meczCommand = new SlashCommandBuilder()
  .setName("mecz")
  .setDescription("Analizuje Twój aktywny (lub ostatni) mecz CS2 na FACEIT.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS);

export const autoCommand = new SlashCommandBuilder()
  .setName("auto")
  .setDescription("Włącza lub wyłącza automatyczne powiadomienia DM o nowych meczach.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS)
  .addStringOption((option) =>
    option
      .setName("status")
      .setDescription("Czy wysyłać automatycznie analizy map na DM po wykryciu meczu")
      .setRequired(true)
      .addChoices(
        { name: "on — włącz automatyczne powiadomienia", value: "on" },
        { name: "off — wyłącz automatyczne powiadomienia", value: "off" }
      )
  );

export const helpCommand = new SlashCommandBuilder()
  .setName("help")
  .setDescription("Pokazuje instrukcję działania bez wtyczki oraz opcjonalnej wtyczki.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS);

export const slashCommands = [
  configCommand.toJSON(),
  linkCommand.toJSON(),
  meczCommand.toJSON(),
  autoCommand.toJSON(),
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
    `[Discord] Zarejestrowano globalnie ${result.size} komend(y): /config, /link, /mecz, /auto, /help.`
  );
  return result;
}
