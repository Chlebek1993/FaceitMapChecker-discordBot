import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../data");
const CONFIG_FILE_PATH = path.join(DATA_DIR, "guild-channels.json");

let state = null;
let writeQueue = Promise.resolve();

function createEmptyState() {
  return {
    guilds: {},
    defaultGuildId: null,
    defaultChannelId: null,
  };
}

function loadState() {
  if (state !== null) {
    return state;
  }

  try {
    const raw = fs.readFileSync(CONFIG_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = {
      guilds: parsed?.guilds && typeof parsed.guilds === "object" ? parsed.guilds : {},
      defaultGuildId:
        typeof parsed?.defaultGuildId === "string" ? parsed.defaultGuildId : null,
      defaultChannelId:
        typeof parsed?.defaultChannelId === "string" ? parsed.defaultChannelId : null,
    };
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.warn("[GuildConfig] Nie udało się odczytać guild-channels.json:", error.message);
    }
    state = createEmptyState();
  }

  return state;
}

export function getSavedChannelForGuild(guildId) {
  if (!guildId) {
    return null;
  }
  const current = loadState();
  return current.guilds[guildId]?.channelId || null;
}

export function getDefaultSavedChannel() {
  const current = loadState();
  if (!current.defaultChannelId) {
    return null;
  }
  return {
    guildId: current.defaultGuildId,
    channelId: current.defaultChannelId,
  };
}

export function hasAnySavedChannel() {
  const current = loadState();
  return Boolean(current.defaultChannelId) || Object.keys(current.guilds).length > 0;
}

export async function setSavedChannelForGuild({
  guildId,
  channelId,
  channelName = null,
  updatedBy = null,
}) {
  const current = loadState();
  current.guilds[guildId] = {
    channelId,
    channelName,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
  current.defaultGuildId = guildId;
  current.defaultChannelId = channelId;

  const snapshot = JSON.stringify(current, null, 2);

  writeQueue = writeQueue.then(async () => {
    await fsPromises.mkdir(DATA_DIR, { recursive: true });
    await fsPromises.writeFile(CONFIG_FILE_PATH, `${snapshot}\n`, "utf8");
  });

  await writeQueue;
  return current.guilds[guildId];
}

export function resetGuildConfigCacheForTests() {
  state = null;
}
