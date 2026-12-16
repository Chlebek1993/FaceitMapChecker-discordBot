import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

export const configCommand = new SlashCommandBuilder()
  .setName("config")
  .setDescription("Ustawia kanał tekstowy do wysyłania analiz meczów FACEIT.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Kanał tekstowy, na który bot ma wysyłać analizy")
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)
  );

export const slashCommands = [configCommand.toJSON()];

/**
 * Registers slash commands via Discord Application API (globally or per guild).
 */
export async function registerSlashCommands(client, { guildId = null } = {}) {
  if (!client?.application) {
    throw new Error("Klient Discord nie jest gotowy do rejestracji komend.");
  }

  if (guildId) {
    const result = await client.application.commands.set(slashCommands, guildId);
    console.log(`[Discord] Zarejestrowano ${result.size} komend(y) dla serwera ${guildId}.`);
    return result;
  }

  const result = await client.application.commands.set(slashCommands);
  console.log(`[Discord] Zarejestrowano globalnie ${result.size} komend(y): /config.`);
  return result;
}
