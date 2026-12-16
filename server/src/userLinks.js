import crypto from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../data");
const LINKS_FILE_PATH = path.join(DATA_DIR, "user-links.json");

const TOKEN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TOKEN_LENGTH = 8;

let state = null;
let writeQueue = Promise.resolve();

function loadState() {
  if (state !== null) {
    return state;
  }

  try {
    const raw = fs.readFileSync(LINKS_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.warn("[UserLinks] Nie udało się odczytać user-links.json:", error.message);
    }
    state = {};
  }

  return state;
}

function generateUniqueToken(currentMap) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let token = "";
    for (let i = 0; i < TOKEN_LENGTH; i += 1) {
      token += TOKEN_ALPHABET[crypto.randomInt(0, TOKEN_ALPHABET.length)];
    }
    if (!Object.hasOwn(currentMap, token)) {
      return token;
    }
  }
  throw new Error("Nie udało się wygenerować unikalnego tokena parowania.");
}

async function persistState(snapshotObj) {
  const snapshot = JSON.stringify(snapshotObj, null, 2);
  writeQueue = writeQueue.then(async () => {
    await fsPromises.mkdir(DATA_DIR, { recursive: true });
    await fsPromises.writeFile(LINKS_FILE_PATH, `${snapshot}\n`, "utf8");
  });
  await writeQueue;
}

export function getUserLinkByToken(rawToken) {
  if (typeof rawToken !== "string") {
    return null;
  }

  const trimmed = rawToken.trim();
  if (!trimmed) {
    return null;
  }

  const current = loadState();
  const normalized = trimmed.toUpperCase();
  const matchedKey = Object.hasOwn(current, trimmed)
    ? trimmed
    : Object.hasOwn(current, normalized)
      ? normalized
      : null;

  if (!matchedKey) {
    return null;
  }

  return {
    token: matchedKey,
    ...current[matchedKey],
  };
}

export async function upsertUserLink({
  discordUserId,
  discordUsername,
  faceitNick,
}) {
  const current = loadState();

  let existingToken = null;
  for (const [token, entry] of Object.entries(current)) {
    if (entry?.discordUserId === discordUserId) {
      existingToken = token;
      break;
    }
  }

  const isNew = existingToken === null;
  const token = existingToken || generateUniqueToken(current);

  current[token] = {
    discordUserId,
    discordUsername,
    faceitNick,
    updatedAt: new Date().toISOString(),
  };

  await persistState(current);

  return {
    token,
    isNew,
    entry: current[token],
  };
}

export function resetUserLinksCacheForTests() {
  state = null;
}

/**
 * Orients match teams so the team containing any candidate FACEIT nick
 * (case-insensitive) is always placed as faction1 ("Twoja drużyna").
 */
export function orientMatchDetailsForPlayer(matchDetails, candidateNicks = []) {
  const normalizedCandidates = candidateNicks
    .filter((nick) => typeof nick === "string" && nick.trim().length > 0)
    .map((nick) => nick.trim().toLowerCase());

  if (normalizedCandidates.length === 0) {
    return { matchDetails, isUserTeamFirst: false };
  }

  const hasNick = (players, targetLower) =>
    Array.isArray(players) &&
    players.some(
      (p) => typeof p?.nickname === "string" && p.nickname.trim().toLowerCase() === targetLower
    );

  for (const targetLower of normalizedCandidates) {
    if (hasNick(matchDetails?.faction1?.players, targetLower)) {
      return { matchDetails, isUserTeamFirst: true };
    }

    if (hasNick(matchDetails?.faction2?.players, targetLower)) {
      return {
        matchDetails: {
          ...matchDetails,
          faction1: matchDetails.faction2,
          faction2: matchDetails.faction1,
        },
        isUserTeamFirst: true,
      };
    }
  }

  return { matchDetails, isUserTeamFirst: false };
}
