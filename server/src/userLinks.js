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
let loadedMtimeMs = null;
let writeQueue = Promise.resolve();

function loadState() {
  try {
    const stat = fs.statSync(LINKS_FILE_PATH);
    if (state !== null && loadedMtimeMs === stat.mtimeMs) {
      return state;
    }

    const raw = fs.readFileSync(LINKS_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    state = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    loadedMtimeMs = stat.mtimeMs;
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.warn(
        `[UserLinks] Nie udało się odczytać ${LINKS_FILE_PATH}:`,
        error.message
      );
    }
    if (state === null) {
      state = {};
      loadedMtimeMs = null;
    }
  }

  return state;
}

export function getLinksFilePath() {
  return LINKS_FILE_PATH;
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
    const stat = await fsPromises.stat(LINKS_FILE_PATH);
    loadedMtimeMs = stat.mtimeMs;
  });
  await writeQueue;
}

export function getUserLinkByToken(rawToken) {
  if (typeof rawToken !== "string") {
    return null;
  }

  const trimmed = rawToken.trim().replace(/^`+|`+$/g, "").trim();
  if (!trimmed) {
    return null;
  }

  const current = loadState();
  const normalized = trimmed.toUpperCase();
  let matchedKey = Object.hasOwn(current, trimmed)
    ? trimmed
    : Object.hasOwn(current, normalized)
      ? normalized
      : null;

  if (!matchedKey) {
    matchedKey =
      Object.keys(current).find((key) => key.trim().toUpperCase() === normalized) ||
      null;
  }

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
  loadedMtimeMs = null;
}

export function normalizeFaceitNickInput(rawNick) {
  if (typeof rawNick !== "string") {
    return "";
  }

  let cleaned = rawNick.trim();
  if (!cleaned) {
    return "";
  }

  const profileUrlMatch = cleaned.match(/\/players\/([^/?#]+)/i);
  if (profileUrlMatch && profileUrlMatch[1]) {
    try {
      cleaned = decodeURIComponent(profileUrlMatch[1]).trim();
    } catch {
      cleaned = profileUrlMatch[1].trim();
    }
  }

  if (cleaned.startsWith("@")) {
    cleaned = cleaned.slice(1).trim();
  }

  return cleaned;
}

function buildNormalizedCandidates(candidateNicks) {
  const seen = new Set();
  const list = [];

  for (const raw of candidateNicks) {
    const cleaned = normalizeFaceitNickInput(raw);
    if (!cleaned) {
      continue;
    }

    const lower = cleaned.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      list.push(lower);
    }

    if (lower.startsWith("team_") && lower.length > 5) {
      const stripped = lower.slice(5);
      if (!seen.has(stripped)) {
        seen.add(stripped);
        list.push(stripped);
      }
    }
  }

  return list;
}

function swapMatchFactions(matchDetails) {
  const faction1 = matchDetails.faction2;
  const faction2 = matchDetails.faction1;
  return {
    ...matchDetails,
    faction1,
    faction2,
    players: [
      ...(Array.isArray(faction1?.players) ? faction1.players : []).map((p) => ({
        ...p,
        team: faction1.name,
      })),
      ...(Array.isArray(faction2?.players) ? faction2.players : []).map((p) => ({
        ...p,
        team: faction2.name,
      })),
    ],
  };
}

function hasPlayerFieldMatch(players, field, targetLower) {
  return (
    Array.isArray(players) &&
    players.some(
      (p) =>
        typeof p?.[field] === "string" &&
        p[field].trim().toLowerCase() === targetLower
    )
  );
}

function hasFactionNameMatch(faction, targetLower) {
  if (typeof faction?.name !== "string") {
    return false;
  }
  const factionLower = faction.name.trim().toLowerCase();
  return factionLower === targetLower || factionLower === `team_${targetLower}`;
}

/**
 * Orients match teams so the team containing any candidate FACEIT nick
 * (case-insensitive) is always placed as faction1 ("Twoja drużyna").
 * Priority: exact player.nickname -> faction.name (incl. team_<nick>) -> player.game_player_name.
 */
export function orientMatchDetailsForPlayer(matchDetails, candidateNicks = []) {
  const normalizedCandidates = buildNormalizedCandidates(candidateNicks);

  if (normalizedCandidates.length === 0) {
    return { matchDetails, isUserTeamFirst: false, matchedBy: null };
  }

  const matchers = [
    {
      name: "nickname",
      check: (faction, targetLower) =>
        hasPlayerFieldMatch(faction?.players, "nickname", targetLower),
    },
    {
      name: "team_name",
      check: (faction, targetLower) => hasFactionNameMatch(faction, targetLower),
    },
    {
      name: "game_player_name",
      check: (faction, targetLower) =>
        hasPlayerFieldMatch(faction?.players, "game_player_name", targetLower),
    },
  ];

  for (const matcher of matchers) {
    for (const targetLower of normalizedCandidates) {
      if (matcher.check(matchDetails?.faction1, targetLower)) {
        return {
          matchDetails,
          isUserTeamFirst: true,
          matchedBy: matcher.name,
        };
      }

      if (matcher.check(matchDetails?.faction2, targetLower)) {
        return {
          matchDetails: swapMatchFactions(matchDetails),
          isUserTeamFirst: true,
          matchedBy: matcher.name,
        };
      }
    }
  }

  return { matchDetails, isUserTeamFirst: false, matchedBy: null };
}
