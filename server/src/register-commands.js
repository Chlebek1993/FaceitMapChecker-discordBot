import { Client, Events, GatewayIntentBits } from "discord.js";
import { registerSlashCommands } from "./commands.js";
import { config } from "./config.js";

async function main() {
  if (!config.discordToken) {
    console.error("[RegisterCommands] Brak DISCORD_TOKEN w server/.env.");
    process.exit(1);
  }

  const guildId = (process.env.DISCORD_GUILD_ID || "").trim() || null;
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  try {
    await new Promise((resolve, reject) => {
      client.once(Events.ClientReady, async (readyClient) => {
        try {
          await registerSlashCommands(readyClient, { guildId });
          resolve();
        } catch (error) {
          reject(error);
        }
      });

      client.login(config.discordToken).catch(reject);
    });
  } finally {
    client.destroy();
  }
}

main().catch((error) => {
  console.error("[RegisterCommands] Błąd rejestracji komend:", error.message);
  process.exit(1);
});
