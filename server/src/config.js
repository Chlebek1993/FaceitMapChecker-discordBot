import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { hasAnySavedChannel } from "./guildConfig.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

export const config = {
  port: Number(process.env.PORT) || 3000,
  faceitApiKey: (process.env.FACEIT_API_KEY || "").trim(),
  discordToken: (process.env.DISCORD_TOKEN || "").trim(),
  discordChannelId: (process.env.DISCORD_CHANNEL_ID || "").trim(),
  extensionDownloadUrl: (process.env.EXTENSION_DOWNLOAD_URL || "").trim(),
};

export function getMissingConfigVars() {
  const missing = [];
  if (!config.faceitApiKey) missing.push("FACEIT_API_KEY");
  if (!config.discordToken) missing.push("DISCORD_TOKEN");
  if (!config.discordChannelId && !hasAnySavedChannel()) {
    missing.push("DISCORD_CHANNEL_ID");
  }
  return missing;
}
