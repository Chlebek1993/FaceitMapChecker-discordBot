import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../data");
const LANGS_FILE_PATH = path.join(DATA_DIR, "user-langs.json");

let state = null;
let loadedMtimeMs = null;
let writeQueue = Promise.resolve();

function loadState() {
  try {
    const stat = fs.statSync(LANGS_FILE_PATH);
    if (state !== null && loadedMtimeMs === stat.mtimeMs) {
      return state;
    }

    const raw = fs.readFileSync(LANGS_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    loadedMtimeMs = stat.mtimeMs;
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.warn("[UserLangs] Nie udało się odczytać user-langs.json:", error.message);
    }
    if (state === null) {
      state = {};
      loadedMtimeMs = null;
    }
  }

  return state;
}

export function getSavedUserLanguage(discordUserId) {
  if (!discordUserId) {
    return null;
  }
  const current = loadState();
  const entry = current[discordUserId];
  return typeof entry === "string" && entry.trim() ? entry.trim() : null;
}

export async function setSavedUserLanguage(discordUserId, langCode) {
  if (!discordUserId || !langCode) {
    return null;
  }

  const current = loadState();
  current[discordUserId] = langCode;

  const snapshot = JSON.stringify(current, null, 2);
  writeQueue = writeQueue.then(async () => {
    await fsPromises.mkdir(DATA_DIR, { recursive: true });
    await fsPromises.writeFile(LANGS_FILE_PATH, `${snapshot}\n`, "utf8");
    const stat = await fsPromises.stat(LANGS_FILE_PATH);
    loadedMtimeMs = stat.mtimeMs;
  });

  await writeQueue;
  return langCode;
}

export function resetUserLangsCacheForTests() {
  state = null;
  loadedMtimeMs = null;
}
