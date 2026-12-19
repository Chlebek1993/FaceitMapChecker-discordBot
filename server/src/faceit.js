import { TtlCache } from "./cache.js";

const FACEIT_API_BASE = "https://open.faceit.com/data/v4";
const PLAYER_STATS_CACHE_TTL_MS = 15 * 60 * 1000;
const DEFAULT_STATS_LIMIT = 30;

export const playerStatsCache = new TtlCache(PLAYER_STATS_CACHE_TTL_MS);

export class FaceitApiError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = "FaceitApiError";
    this.statusCode = statusCode;
  }
}

function extractFaction(faction, fallbackName) {
  const name = faction?.name || faction?.nickname || fallbackName;
  const rawRoster = faction?.roster || faction?.players || faction?.roster_v1 || [];

  const players = rawRoster.map((player) => {
    const entry = {
      player_id: player?.player_id || "",
      nickname: player?.nickname || "Nieznany gracz",
    };

    if (typeof player?.game_player_name === "string" && player.game_player_name.trim()) {
      entry.game_player_name = player.game_player_name.trim();
    }
    if (typeof player?.game_player_id === "string" && player.game_player_id.trim()) {
      entry.game_player_id = player.game_player_id.trim();
    }

    return entry;
  });

  const extracted = { name, players };
  if (typeof faction?.nickname === "string" && faction.nickname.trim()) {
    extracted.nickname = faction.nickname.trim();
  }
  return extracted;
}

/**
 * Fetches match details from FACEIT Data API v4 and extracts both teams and players.
 */
export async function fetchMatchTeamsAndPlayers(matchId, apiKey) {
  const url = `${FACEIT_API_BASE}/matches/${encodeURIComponent(matchId)}`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    let details = "";
    try {
      const errBody = await response.json();
      details = errBody?.errors?.[0]?.message || errBody?.message || "";
    } catch {
      details = "";
    }

    if (response.status === 404) {
      throw new FaceitApiError(`Nie znaleziono meczu o ID "${matchId}" w FACEIT API.`, 404);
    }
    if (response.status === 401 || response.status === 403) {
      throw new FaceitApiError("Nieprawidłowy lub brakujący klucz FACEIT_API_KEY.", 502);
    }

    throw new FaceitApiError(
      `Błąd FACEIT API (${response.status})${details ? `: ${details}` : ""}`,
      502
    );
  }

  const data = await response.json();

  const faction1 = extractFaction(data?.teams?.faction1, "Drużyna 1");
  const faction2 = extractFaction(data?.teams?.faction2, "Drużyna 2");

  const players = [
    ...faction1.players.map((p) => ({ ...p, team: faction1.name })),
    ...faction2.players.map((p) => ({ ...p, team: faction2.name })),
  ];

  const matchUrl = typeof data?.faceit_url === "string"
    ? data.faceit_url.replace("{lang}", "pl")
    : null;

  return {
    matchId: data?.match_id || matchId,
    game: data?.game || "cs2",
    region: data?.region || null,
    competitionName: data?.competition_name || null,
    status: data?.status || null,
    matchUrl,
    faction1,
    faction2,
    players,
  };
}

/**
 * Fetches recent CS2 match stats for a single FACEIT player.
 */
export async function fetchPlayerCs2Stats(playerId, apiKey, limit = DEFAULT_STATS_LIMIT) {
  if (!playerId) {
    return [];
  }

  const url = `${FACEIT_API_BASE}/players/${encodeURIComponent(playerId)}/games/cs2/stats?limit=${limit}`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new FaceitApiError("Nieprawidłowy lub brakujący klucz FACEIT_API_KEY.", 502);
    }
    throw new FaceitApiError(
      `Błąd pobierania statystyk gracza ${playerId} (${response.status}).`,
      502
    );
  }

  const data = await response.json();
  return Array.isArray(data?.items) ? data.items : [];
}

/**
 * Fetches CS2 stats for all players in parallel using Promise.allSettled and a 15-minute TTL cache.
 */
export async function fetchPlayersStatsBatch(players, apiKey, { limit = DEFAULT_STATS_LIMIT } = {}) {
  const validPlayers = players.filter((p) => Boolean(p?.player_id));
  const cacheKeyPrefix = `cs2:${limit}:`;

  const settled = await Promise.allSettled(
    validPlayers.map(async (player) => {
      const result = await playerStatsCache.getOrFetch(
        `${cacheKeyPrefix}${player.player_id}`,
        () => fetchPlayerCs2Stats(player.player_id, apiKey, limit)
      );
      return {
        playerId: player.player_id,
        items: result.value,
        fromCache: result.fromCache,
      };
    })
  );

  const byPlayerId = new Map();
  let succeeded = 0;
  let failed = 0;
  let cacheHits = 0;

  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      succeeded += 1;
      if (outcome.value.fromCache) {
        cacheHits += 1;
      }
      byPlayerId.set(outcome.value.playerId, outcome.value.items);
    } else {
      failed += 1;
      console.warn("[FACEIT] Nie udało się pobrać statystyk gracza:", outcome.reason?.message);
    }
  }

  return {
    byPlayerId,
    total: validPlayers.length,
    succeeded,
    failed,
    cacheHits,
  };
}

export const ACTIVE_MATCH_STATUSES = new Set([
  "CREATED",
  "WAITING",
  "CAPTAIN_PICK",
  "CHECK_IN",
  "VOTING",
  "CONFIGURING",
  "READY",
  "WARMUP",
  "ONGOING",
  "LIVE",
  "IN_PROGRESS",
  "STARTED",
  "PLAYING",
  "PAUSED",
  "MANUAL_RESULT",
]);

const TERMINAL_MATCH_STATUSES = new Set([
  "FINISHED",
  "CANCELLED",
  "ABORTED",
  "WALKOVER",
  "COMPLETED",
  "ENDED",
]);

export function isMatchActiveStatus(status) {
  if (typeof status !== "string") {
    return false;
  }
  const normalized = status.trim().toUpperCase();
  if (!normalized || TERMINAL_MATCH_STATUSES.has(normalized)) {
    return false;
  }
  return ACTIVE_MATCH_STATUSES.has(normalized) || !TERMINAL_MATCH_STATUSES.has(normalized);
}

export function isMatchPotentiallyActiveHistoryItem(item) {
  if (!item || typeof item !== "object") {
    return false;
  }
  const normalizedStatus =
    typeof item.status === "string" ? item.status.trim().toUpperCase() : "";
  if (TERMINAL_MATCH_STATUSES.has(normalizedStatus)) {
    return false;
  }
  if (ACTIVE_MATCH_STATUSES.has(normalizedStatus)) {
    return true;
  }
  return !item.finished_at;
}

/**
 * Looks up a FACEIT player by nickname (`GET /data/v4/players?nickname=...`).
 * Returns `{ player_id, nickname }` or `null` when not found (404).
 */
export async function fetchPlayerByNickname(nickname, apiKey) {
  const cleanNick = typeof nickname === "string" ? nickname.trim() : "";
  if (!cleanNick || !apiKey) {
    return null;
  }

  const url = `${FACEIT_API_BASE}/players?nickname=${encodeURIComponent(cleanNick)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new FaceitApiError("Nieprawidłowy lub brakujący klucz FACEIT_API_KEY.", 502);
    }
    if (response.status === 429) {
      throw new FaceitApiError("Przekroczono limit zapytań FACEIT API (429).", 429);
    }
    throw new FaceitApiError(
      `Błąd wyszukiwania gracza "${cleanNick}" w FACEIT API (${response.status}).`,
      502
    );
  }

  const data = await response.json();
  if (!data?.player_id) {
    return null;
  }

  return {
    player_id: data.player_id,
    nickname: data.nickname || cleanNick,
  };
}

/**
 * Fetches recent matches for a FACEIT player (`GET /data/v4/players/{player_id}/history`).
 */
export async function fetchPlayerMatchHistory(
  playerId,
  apiKey,
  { game = "cs2", limit = 5 } = {}
) {
  if (!playerId || !apiKey) {
    return [];
  }

  const url =
    `${FACEIT_API_BASE}/players/${encodeURIComponent(playerId)}/history` +
    `?game=${encodeURIComponent(game)}&offset=0&limit=${limit}`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (response.status === 404) {
    return [];
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new FaceitApiError("Nieprawidłowy lub brakujący klucz FACEIT_API_KEY.", 502);
    }
    if (response.status === 429) {
      throw new FaceitApiError("Przekroczono limit zapytań FACEIT API (429).", 429);
    }
    throw new FaceitApiError(
      `Błąd pobierania historii meczów gracza ${playerId} (${response.status}).`,
      502
    );
  }

  const data = await response.json();
  return Array.isArray(data?.items) ? data.items : [];
}

const playerHubsCache = new TtlCache(10 * 60 * 1000);

/**
 * Fetches CS2 hubs a player belongs to (cached 10 min).
 */
export async function fetchPlayerHubs(playerId, apiKey) {
  if (!playerId || !apiKey) {
    return [];
  }

  const { value } = await playerHubsCache.getOrFetch(
    `hubs:${playerId}`,
    async () => {
      const url = `${FACEIT_API_BASE}/players/${encodeURIComponent(playerId)}/hubs?limit=10`;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      });

      if (response.status === 404) {
        return [];
      }
      if (!response.ok) {
        if (response.status === 429) {
          throw new FaceitApiError("Przekroczono limit zapytań FACEIT API (429).", 429);
        }
        return [];
      }

      const data = await response.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      return items.filter(
        (hub) => !hub?.game_id || String(hub.game_id).toLowerCase() === "cs2"
      );
    }
  );

  return value;
}

/**
 * Fetches ongoing matches in a FACEIT hub (`GET /data/v4/hubs/{hub_id}/matches?type=ongoing`).
 */
export async function fetchHubOngoingMatches(hubId, apiKey, limit = 10) {
  if (!hubId || !apiKey) {
    return [];
  }

  const url = `${FACEIT_API_BASE}/hubs/${encodeURIComponent(hubId)}/matches?type=ongoing&limit=${limit}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    if (response.status === 429) {
      throw new FaceitApiError("Przekroczono limit zapytań FACEIT API (429).", 429);
    }
    return [];
  }

  const data = await response.json();
  return Array.isArray(data?.items) ? data.items : [];
}
