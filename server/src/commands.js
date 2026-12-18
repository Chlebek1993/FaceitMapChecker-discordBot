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
  .setDescription("Sets the Discord text channel for FACEIT match analysis embeds.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setIntegrationTypes([ApplicationIntegrationType.GuildInstall])
  .setContexts([InteractionContextType.Guild])
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Text channel for match analysis embeds")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)
  );

export const linkCommand = new SlashCommandBuilder()
  .setName("link")
  .setDescription("Links your Discord account to your FACEIT nickname and enables DM alerts.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS)
  .addStringOption((option) =>
    option
      .setName("faceit_nick")
      .setDescription("Your exact FACEIT nickname")
      .setMinLength(1)
      .setMaxLength(64)
      .setRequired(true)
  );

export const unlinkCommand = new SlashCommandBuilder()
  .setName("unlink")
  .setDescription("Unlinks your FACEIT account and stops automatic DM notifications.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS);

export const meczCommand = new SlashCommandBuilder()
  .setName("mecz")
  .setDescription("Analyzes your active (or latest) CS2 match on FACEIT.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS);

export const autoCommand = new SlashCommandBuilder()
  .setName("auto")
  .setDescription("Enables or disables automatic DM alerts for new FACEIT matches.")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS)
  .addStringOption((option) =>
    option
      .setName("status")
      .setDescription("Automatic DM alerts for new matches")
      .setRequired(true)
      .addChoices(
        { name: "on — enable automatic DM alerts", value: "on" },
        { name: "off — disable automatic DM alerts", value: "off" }
      )
  );

export const helpCommand = new SlashCommandBuilder()
  .setName("help")
  .setDescription("Choose your language and view bot instructions (/link, /mecz, /auto, /unlink).")
  .setIntegrationTypes(USER_AND_GUILD_INTEGRATIONS)
  .setContexts(ALL_INTERACTION_CONTEXTS);

export const slashCommands = [
  configCommand.toJSON(),
  linkCommand.toJSON(),
  unlinkCommand.toJSON(),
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
    `[Discord] Zarejestrowano globalnie ${result.size} komend(y): /config, /link, /unlink, /mecz, /auto, /help.`
  );
  return result;
}
