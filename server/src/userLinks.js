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

function formatUserLinkRecord(token, entry) {
  if (!entry || typeof entry !== "object") {
    return null;
  }

  return {
    token,
    ...entry,
    faceitPlayerId:
      typeof entry.faceitPlayerId === "string" && entry.faceitPlayerId.trim()
        ? entry.faceitPlayerId.trim()
        : null,
    autoNotify: entry.autoNotify !== false,
  };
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

  return formatUserLinkRecord(matchedKey, current[matchedKey]);
}

export function getUserLinkByDiscordId(discordUserId) {
  if (!discordUserId) {
    return null;
  }

  const current = loadState();
  for (const [token, entry] of Object.entries(current)) {
    if (entry?.discordUserId === discordUserId) {
      return formatUserLinkRecord(token, entry);
    }
  }
  return null;
}

export function getAutoNotifyUsers() {
  const current = loadState();
  const byDiscordUserId = new Map();

  for (const [token, entry] of Object.entries(current)) {
    if (!entry?.discordUserId || entry.autoNotify === false) {
      continue;
    }
    const existing = byDiscordUserId.get(entry.discordUserId);
    if (!existing || String(entry.updatedAt || "") > String(existing.updatedAt || "")) {
      byDiscordUserId.set(entry.discordUserId, formatUserLinkRecord(token, entry));
    }
  }

  return [...byDiscordUserId.values()];
}

export async function upsertUserLink({
  discordUserId,
  discordUsername,
  faceitNick,
  faceitPlayerId = null,
  autoNotify = undefined,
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
  const existingEntry = existingToken ? current[existingToken] : null;

  const sameNick =
    existingEntry?.faceitNick &&
    existingEntry.faceitNick.trim().toLowerCase() === faceitNick.trim().toLowerCase();

  const resolvedPlayerId =
    typeof faceitPlayerId === "string" && faceitPlayerId.trim()
      ? faceitPlayerId.trim()
      : sameNick && existingEntry?.faceitPlayerId
        ? existingEntry.faceitPlayerId
        : null;

  const resolvedAutoNotify =
    typeof autoNotify === "boolean"
      ? autoNotify
      : typeof existingEntry?.autoNotify === "boolean"
        ? existingEntry.autoNotify
        : true;

  current[token] = {
    discordUserId,
    discordUsername,
    faceitNick,
    faceitPlayerId: resolvedPlayerId,
    autoNotify: resolvedAutoNotify,
    updatedAt: new Date().toISOString(),
  };

  await persistState(current);

  return {
    token,
    isNew,
    entry: formatUserLinkRecord(token, current[token]),
  };
}

export async function setUserAutoNotify(discordUserId, enabled) {
  const current = loadState();

  for (const [token, entry] of Object.entries(current)) {
    if (entry?.discordUserId === discordUserId) {
      current[token] = {
        ...entry,
        autoNotify: Boolean(enabled),
        updatedAt: new Date().toISOString(),
      };
      await persistState(current);
      return formatUserLinkRecord(token, current[token]);
    }
  }

  return null;
}

export async function updateUserFaceitPlayerId(discordUserId, faceitPlayerId) {
  if (!discordUserId || !faceitPlayerId) {
    return null;
  }

  const current = loadState();
  for (const [token, entry] of Object.entries(current)) {
    if (entry?.discordUserId === discordUserId) {
      if (entry.faceitPlayerId === faceitPlayerId) {
        return formatUserLinkRecord(token, entry);
      }
      current[token] = {
        ...entry,
        faceitPlayerId,
        updatedAt: new Date().toISOString(),
      };
      await persistState(current);
      return formatUserLinkRecord(token, current[token]);
    }
  }

  return null;
}

export async function removeUserLinkByDiscordId(discordUserId) {
  if (!discordUserId) {
    return { removed: false, faceitNick: null };
  }

  const current = loadState();
  let removedNick = null;
  let removedCount = 0;

  for (const [token, entry] of Object.entries(current)) {
    if (entry?.discordUserId === discordUserId) {
      if (!removedNick && entry?.faceitNick) {
        removedNick = entry.faceitNick;
      }
      delete current[token];
      removedCount += 1;
    }
  }

  if (removedCount === 0) {
    return { removed: false, faceitNick: null };
  }

  await persistState(current);
  return {
    removed: true,
    faceitNick: removedNick,
    removedCount,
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
  for (const field of ["name", "nickname"]) {
    if (typeof faction?.[field] !== "string") {
      continue;
    }
    const factionLower = faction[field].trim().toLowerCase();
    if (factionLower === targetLower || factionLower === `team_${targetLower}`) {
      return true;
    }
  }
  return false;
}

/**
 * Orients match teams so the team containing any candidate FACEIT nick/ID
 * (case-insensitive) is always placed as faction1 ("Twoja drużyna").
 * Priority: exact player.nickname -> faction.name/nickname (incl. team_<nick>) -> player.game_player_name -> player_id/game_player_id.
 */
export function orientMatchDetailsForPlayer(matchDetails, candidateNicks = []) {
  const normalizedCandidates = buildNormalizedCandidates(candidateNicks);

  if (normalizedCandidates.length === 0) {
    return {
      matchDetails,
      isUserTeamFirst: false,
      matchedBy: null,
      matchedFaction: "none",
      matchedCandidate: null,
      swapped: false,
      checkedCandidates: [],
    };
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
    {
      name: "player_id",
      check: (faction, targetLower) =>
        hasPlayerFieldMatch(faction?.players, "player_id", targetLower) ||
        hasPlayerFieldMatch(faction?.players, "game_player_id", targetLower),
    },
  ];

  for (const matcher of matchers) {
    for (const targetLower of normalizedCandidates) {
      if (matcher.check(matchDetails?.faction1, targetLower)) {
        return {
          matchDetails,
          isUserTeamFirst: true,
          matchedBy: matcher.name,
          matchedFaction: "faction1",
          matchedCandidate: targetLower,
          swapped: false,
          checkedCandidates: normalizedCandidates,
        };
      }

      if (matcher.check(matchDetails?.faction2, targetLower)) {
        return {
          matchDetails: swapMatchFactions(matchDetails),
          isUserTeamFirst: true,
          matchedBy: matcher.name,
          matchedFaction: "faction2",
          matchedCandidate: targetLower,
          swapped: true,
          checkedCandidates: normalizedCandidates,
        };
      }
    }
  }

  return {
    matchDetails,
    isUserTeamFirst: false,
    matchedBy: null,
    matchedFaction: "none",
    matchedCandidate: null,
    swapped: false,
    checkedCandidates: normalizedCandidates,
  };
}
