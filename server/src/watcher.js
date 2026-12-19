import { config } from "./config.js";
import { isDiscordReady, sendMatchEmbed } from "./discord.js";
import {
  FaceitApiError,
  fetchHubOngoingMatches,
  fetchPlayerHubs,
  fetchPlayerMatchHistory,
  isMatchActiveStatus,
  isMatchPotentiallyActiveHistoryItem,
} from "./faceit.js";
import {
  analyzeMatchForCandidates,
  buildMatchDedupKey,
  ensureUserFaceitPlayerId,
  hasUserReceivedMatch,
  recordUserMatchDelivered,
  runCoalescedAnalysis,
} from "./matchService.js";
import { getAutoNotifyUsers } from "./userLinks.js";

const RATE_LIMIT_BACKOFF_MS = 60 * 1000;
const FAILED_DM_RETRY_COOLDOWN_MS = 10 * 60 * 1000;

const failedDmAttempts = new Map();
const lastObservedHistoryByPlayer = new Map();
let timer = null;
let stopped = true;

function isDmRetryBlocked(matchId, discordUserId) {
  const key = buildMatchDedupKey(matchId, discordUserId);
  const failedAt = failedDmAttempts.get(key);
  if (!failedAt) {
    return false;
  }
  if (Date.now() - failedAt > FAILED_DM_RETRY_COOLDOWN_MS) {
    failedDmAttempts.delete(key);
    return false;
  }
  return true;
}

function markDmAttemptFailed(matchId, discordUserId) {
  const now = Date.now();
  failedDmAttempts.set(buildMatchDedupKey(matchId, discordUserId), now);

  if (failedDmAttempts.size > 200) {
    for (const [key, ts] of failedDmAttempts.entries()) {
      if (now - ts > FAILED_DM_RETRY_COOLDOWN_MS) {
        failedDmAttempts.delete(key);
      }
    }
  }
}

function hubMatchContainsPlayer(matchItem, playerId, nickname) {
  const targetNick = typeof nickname === "string" ? nickname.trim().toLowerCase() : "";
  for (const side of ["faction1", "faction2"]) {
    const roster =
      matchItem?.teams?.[side]?.roster ||
      matchItem?.teams?.[side]?.players ||
      [];
    for (const p of roster) {
      if (playerId && p?.player_id === playerId) {
        return true;
      }
      if (
        targetNick &&
        typeof p?.nickname === "string" &&
        p.nickname.trim().toLowerCase() === targetNick
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function processWatchedUser(user, apiKey = config.faceitApiKey) {
  const playerId = await ensureUserFaceitPlayerId(user, apiKey);
  if (!playerId) {
    return { checked: false, sent: 0 };
  }

  const candidateMatches = [];
  const seenIds = new Set();

  const history = await fetchPlayerMatchHistory(playerId, apiKey, {
    game: "cs2",
    limit: 3,
  });

  const latestItem = history[0] || null;
  if (latestItem?.match_id) {
    const signature = `${latestItem.match_id}:${latestItem.status || "-"}:${latestItem.finished_at || 0}`;
    if (lastObservedHistoryByPlayer.get(playerId) !== signature) {
      lastObservedHistoryByPlayer.set(playerId, signature);
      console.log(
        `[Watcher] Najnowszy wpis /history dla ${user.faceitNick} (${playerId}): ` +
        `matchId=${latestItem.match_id} status=${latestItem.status || "-"} ` +
        `finished_at=${latestItem.finished_at || 0} potentiallyActive=${isMatchPotentiallyActiveHistoryItem(latestItem)}`
      );
    }
  }

  for (const item of history) {
    if (item?.match_id && isMatchPotentiallyActiveHistoryItem(item) && !seenIds.has(item.match_id)) {
      seenIds.add(item.match_id);
      candidateMatches.push(item);
    }
  }

  const hubs = await fetchPlayerHubs(playerId, apiKey);
  for (const hub of hubs) {
    if (!hub?.hub_id) {
      continue;
    }
    const ongoing = await fetchHubOngoingMatches(hub.hub_id, apiKey, 10);
    for (const item of ongoing) {
      if (
        item?.match_id &&
        !seenIds.has(item.match_id) &&
        hubMatchContainsPlayer(item, playerId, user.faceitNick)
      ) {
        seenIds.add(item.match_id);
        candidateMatches.push(item);
      }
    }
  }

  let sentCount = 0;

  for (const item of candidateMatches) {
    const matchId = item?.match_id;
    if (!matchId) {
      continue;
    }

    if (
      hasUserReceivedMatch(matchId, user.discordUserId) ||
      isDmRetryBlocked(matchId, user.discordUserId)
    ) {
      continue;
    }

    const dedupKey = buildMatchDedupKey(matchId, user.discordUserId);
    const { joinedInFlight, promise } = runCoalescedAnalysis(dedupKey, async () => {
      const analysisResult = await analyzeMatchForCandidates(
        matchId,
        [user.faceitNick, playerId],
        apiKey
      );

      if (!isMatchActiveStatus(analysisResult.matchDetails.status)) {
        return null;
      }

      if (hasUserReceivedMatch(matchId, user.discordUserId)) {
        return null;
      }

      const discordMessageId = await sendMatchEmbed({
        channelId: config.discordChannelId,
        targetUserId: user.discordUserId,
        isUserTeamFirst: analysisResult.isUserTeamFirst,
        matchDetails: analysisResult.matchDetails,
        analysis: analysisResult.analysis,
        statsMeta: analysisResult.statsMeta,
      });

      const payload = {
        ok: true,
        matchId: analysisResult.matchDetails.matchId,
        deliveryMode: "dm",
        isUserTeamFirst: analysisResult.isUserTeamFirst,
        matchedFaction: analysisResult.matchedFaction,
        swapped: analysisResult.swapped,
        teams: {
          faction1: analysisResult.matchDetails.faction1,
          faction2: analysisResult.matchDetails.faction2,
        },
        playersCount: analysisResult.matchDetails.players.length,
        statsMeta: analysisResult.statsMeta,
        analysis: analysisResult.analysis,
        discordMessageId,
      };

      recordUserMatchDelivered(matchId, user.discordUserId, payload);
      return payload;
    });

    try {
      const payload = await promise;
      if (payload && !joinedInFlight) {
        sentCount += 1;
        console.log(
          `[Watcher] Wysłano auto-analizę matchId=${matchId} do discordUserId=${user.discordUserId} ` +
          `(nick=${user.faceitNick} swapped=${payload.swapped})`
        );
      }
    } catch (error) {
      if (error?.discordCode === 50007 || error?.statusCode === 403) {
        markDmAttemptFailed(matchId, user.discordUserId);
      }
      throw error;
    }
  }

  return { checked: true, sent: sentCount };
}

export async function runWatcherCycle() {
  if (!isDiscordReady() || !config.faceitApiKey) {
    return { skipped: true, rateLimited: false };
  }

  const users = getAutoNotifyUsers();
  if (users.length === 0) {
    return { skipped: false, rateLimited: false, usersChecked: 0, sent: 0 };
  }

  let usersChecked = 0;
  let totalSent = 0;

  for (const user of users) {
    if (stopped) {
      break;
    }

    try {
      const res = await processWatchedUser(user, config.faceitApiKey);
      if (res.checked) {
        usersChecked += 1;
      }
      totalSent += res.sent;
    } catch (error) {
      if (error instanceof FaceitApiError && error.statusCode === 429) {
        console.warn(
          "[Watcher] Limit zapytań FACEIT API (429) — wstrzymuję cykl i wydłużam przerwę."
        );
        return { skipped: false, rateLimited: true, usersChecked, sent: totalSent };
      }

      console.warn(
        `[Watcher] Błąd sprawdzania gracza ${user.faceitNick} (${user.discordUserId}): ${error.message}`
      );
    }
  }

  return { skipped: false, rateLimited: false, usersChecked, sent: totalSent };
}

function scheduleNextCycle(delayMs) {
  if (stopped) {
    return;
  }

  timer = setTimeout(async () => {
    const result = await runWatcherCycle().catch((error) => {
      console.error("[Watcher] Nieoczekiwany błąd cyklu:", error.message);
      return { rateLimited: false };
    });

    const nextDelay = result?.rateLimited
      ? Math.max(config.pollIntervalMs, RATE_LIMIT_BACKOFF_MS)
      : config.pollIntervalMs;

    scheduleNextCycle(nextDelay);
  }, delayMs);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

export function startMatchWatcher() {
  if (!config.enableMatchPolling) {
    console.log("[Watcher] Wyłączony (ENABLE_MATCH_POLLING=false).");
    return false;
  }

  if (!stopped) {
    return true;
  }

  stopped = false;
  console.log(
    `[Watcher] Uruchomiono sprawdzanie aktywnych meczów co ${config.pollIntervalMs} ms.`
  );
  scheduleNextCycle(Math.min(config.pollIntervalMs, 5000));
  return true;
}

export function stopMatchWatcher() {
  stopped = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}
