import { analyzeMatchMaps } from "./analyzer.js";
import { config } from "./config.js";
import {
  fetchMatchTeamsAndPlayers,
  fetchPlayerByNickname,
  fetchPlayersStatsBatch,
} from "./faceit.js";
import {
  orientMatchDetailsForPlayer,
  updateUserFaceitPlayerId,
} from "./userLinks.js";

const CHANNEL_DEDUP_WINDOW_MS = 25 * 1000;
const USER_MATCH_DEDUP_TTL_MS = 6 * 60 * 60 * 1000;

const inFlightAnalyses = new Map();
const recentChannelDeliveries = new Map();
const deliveredUserMatches = new Map();

export function buildMatchDedupKey(matchId, targetUserId) {
  return `${matchId}::${targetUserId || "channel"}`;
}

export function getRecentChannelDelivery(matchId) {
  const key = buildMatchDedupKey(matchId, null);
  const entry = recentChannelDeliveries.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.createdAt > CHANNEL_DEDUP_WINDOW_MS) {
    recentChannelDeliveries.delete(key);
    return null;
  }
  return entry.payload;
}

export function saveRecentChannelDelivery(matchId, payload) {
  const now = Date.now();
  recentChannelDeliveries.set(buildMatchDedupKey(matchId, null), {
    createdAt: now,
    payload,
  });

  if (recentChannelDeliveries.size > 200) {
    for (const [key, item] of recentChannelDeliveries.entries()) {
      if (now - item.createdAt > CHANNEL_DEDUP_WINDOW_MS) {
        recentChannelDeliveries.delete(key);
      }
    }
  }
}

export function getUserMatchDelivery(matchId, discordUserId) {
  if (!matchId || !discordUserId) {
    return null;
  }

  const key = buildMatchDedupKey(matchId, discordUserId);
  const entry = deliveredUserMatches.get(key);
  if (!entry) {
    return null;
  }

  if (Date.now() - entry.createdAt > USER_MATCH_DEDUP_TTL_MS) {
    deliveredUserMatches.delete(key);
    return null;
  }

  return entry.payload;
}

export function hasUserReceivedMatch(matchId, discordUserId) {
  return getUserMatchDelivery(matchId, discordUserId) !== null;
}

export function recordUserMatchDelivered(matchId, discordUserId, payload = {}) {
  if (!matchId || !discordUserId) {
    return;
  }

  const now = Date.now();
  const key = buildMatchDedupKey(matchId, discordUserId);
  deliveredUserMatches.set(key, { createdAt: now, payload });

  if (deliveredUserMatches.size > 500) {
    for (const [entryKey, item] of deliveredUserMatches.entries()) {
      if (now - item.createdAt > USER_MATCH_DEDUP_TTL_MS) {
        deliveredUserMatches.delete(entryKey);
      }
    }
  }
}

export function runCoalescedAnalysis(dedupKey, factory) {
  const existing = inFlightAnalyses.get(dedupKey);
  if (existing) {
    return { joinedInFlight: true, promise: existing };
  }

  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      inFlightAnalyses.delete(dedupKey);
    });

  inFlightAnalyses.set(dedupKey, promise);
  return { joinedInFlight: false, promise };
}

/**
 * Ensures `faceitPlayerId` is populated on a userLink (backfilling legacy entries).
 */
export async function ensureUserFaceitPlayerId(
  userLink,
  apiKey = config.faceitApiKey
) {
  if (!userLink) {
    return null;
  }
  if (userLink.faceitPlayerId) {
    return userLink.faceitPlayerId;
  }
  if (!userLink.faceitNick || !apiKey) {
    return null;
  }

  const player = await fetchPlayerByNickname(userLink.faceitNick, apiKey);
  if (!player?.player_id) {
    return null;
  }

  await updateUserFaceitPlayerId(userLink.discordUserId, player.player_id);
  return player.player_id;
}

/**
 * Fetches match details + last 30 CS2 games for all 10 players and computes map analysis
 * oriented around the matching team.
 */
export async function analyzeMatchForCandidates(
  matchId,
  candidateNicks = [],
  apiKey = config.faceitApiKey
) {
  const startedAt = Date.now();
  const rawMatchDetails = await fetchMatchTeamsAndPlayers(matchId, apiKey);
  const orientation = orientMatchDetailsForPlayer(rawMatchDetails, candidateNicks);

  const statsBatch = await fetchPlayersStatsBatch(
    orientation.matchDetails.players,
    apiKey,
    { limit: 30 }
  );

  const analysis = analyzeMatchMaps({
    faction1: orientation.matchDetails.faction1,
    faction2: orientation.matchDetails.faction2,
    playerStatsById: statsBatch.byPlayerId,
  });

  const statsMeta = {
    total: statsBatch.total,
    succeeded: statsBatch.succeeded,
    failed: statsBatch.failed,
    cacheHits: statsBatch.cacheHits,
    durationMs: Date.now() - startedAt,
  };

  return {
    ...orientation,
    analysis,
    statsMeta,
  };
}

export function resetMatchServiceStateForTests() {
  inFlightAnalyses.clear();
  recentChannelDeliveries.clear();
  deliveredUserMatches.clear();
}
