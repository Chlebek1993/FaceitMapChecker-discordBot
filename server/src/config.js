import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { hasAnySavedChannel } from "./guildConfig.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const rawPollInterval = Number(process.env.POLL_INTERVAL_MS);

export const config = {
  port: Number(process.env.PORT) || 3000,
  faceitApiKey: (process.env.FACEIT_API_KEY || "").trim(),
  discordToken: (process.env.DISCORD_TOKEN || "").trim(),
  discordChannelId: (process.env.DISCORD_CHANNEL_ID || "").trim(),
  extensionDownloadUrl: (process.env.EXTENSION_DOWNLOAD_URL || "").trim(),
  faceitWebhookSecret: (process.env.FACEIT_WEBHOOK_SECRET || "").trim(),
  pollIntervalMs:
    Number.isFinite(rawPollInterval) && rawPollInterval >= 3000
      ? rawPollInterval
      : 5000,
  enableMatchPolling:
    String(process.env.ENABLE_MATCH_POLLING || "true").trim().toLowerCase() !== "false",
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
