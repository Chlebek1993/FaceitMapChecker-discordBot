import { config } from "./config.js";
import { isDiscordReady, sendMatchEmbed } from "./discord.js";
import { fetchMatchTeamsAndPlayers } from "./faceit.js";
import {
  analyzeMatchForCandidates,
  buildMatchDedupKey,
  hasUserReceivedMatch,
  recordUserMatchDelivered,
  runCoalescedAnalysis,
} from "./matchService.js";
import { getAutoNotifyUsers } from "./userLinks.js";

const SUPPORTED_MATCH_EVENTS = new Set([
  "match_object_created",
  "match_status_configuring",
  "match_status_ready",
]);

function extractWebhookPlayers(dataNode) {
  const players = [];
  for (const side of ["faction1", "faction2"]) {
    const roster =
      dataNode?.teams?.[side]?.roster ||
      dataNode?.teams?.[side]?.players ||
      dataNode?.teams?.[side]?.roster_v1 ||
      [];
    for (const p of roster) {
      players.push({
        player_id: p?.player_id || p?.id || "",
        nickname: p?.nickname || "",
      });
    }
  }
  return players;
}

function findMatchedLinkedUsers(users, players) {
  if (!Array.isArray(players) || players.length === 0) {
    return [];
  }

  const playerIds = new Set(
    players.map((p) => p.player_id).filter((id) => typeof id === "string" && id.length > 0)
  );
  const playerNicks = new Set(
    players
      .map((p) => (typeof p.nickname === "string" ? p.nickname.trim().toLowerCase() : ""))
      .filter(Boolean)
  );

  return users.filter((user) => {
    if (user.faceitPlayerId && playerIds.has(user.faceitPlayerId)) {
      return true;
    }
    const linkedNick =
      typeof user.faceitNick === "string" ? user.faceitNick.trim().toLowerCase() : "";
    return Boolean(linkedNick && playerNicks.has(linkedNick));
  });
}

export async function handleFaceitWebhook(req, res) {
  if (config.faceitWebhookSecret) {
    const provided =
      req.get("x-webhook-secret") ||
      req.get("authorization")?.replace(/^Bearer\s+/i, "") ||
      (typeof req.query?.secret === "string" ? req.query.secret : "") ||
      "";
    if (provided.trim() !== config.faceitWebhookSecret) {
      return res.status(401).json({ ok: false, error: "Unauthorized webhook" });
    }
  }

  const body = req.body || {};
  const eventName = String(body.event || body.type || "").trim().toLowerCase();
  const dataNode = body.payload || body.data || body;
  const matchId = String(dataNode?.id || dataNode?.match_id || "").trim();

  console.log(`[Webhook] Otrzymano event=${eventName || "-"} matchId=${matchId || "-"}`);

  if (eventName && !SUPPORTED_MATCH_EVENTS.has(eventName)) {
    return res.status(200).json({ ok: true, ignored: true, event: eventName });
  }

  if (!matchId) {
    return res.status(400).json({ ok: false, error: "Missing match id in webhook" });
  }

  if (!isDiscordReady() || !config.faceitApiKey) {
    return res.status(202).json({ ok: true, skipped: "service-not-ready" });
  }

  const users = getAutoNotifyUsers();
  if (users.length === 0) {
    return res.status(200).json({ ok: true, matchedUsers: 0 });
  }

  try {
    let players = extractWebhookPlayers(dataNode);
    if (players.length === 0) {
      const details = await fetchMatchTeamsAndPlayers(matchId, config.faceitApiKey);
      players = details.players;
    }

    const matchedUsers = findMatchedLinkedUsers(users, players);
    if (matchedUsers.length === 0) {
      return res.status(200).json({ ok: true, matchId, matchedUsers: 0 });
    }

    let delivered = 0;

    for (const user of matchedUsers) {
      if (hasUserReceivedMatch(matchId, user.discordUserId)) {
        continue;
      }

      const dedupKey = buildMatchDedupKey(matchId, user.discordUserId);
      const { joinedInFlight, promise } = runCoalescedAnalysis(dedupKey, async () => {
        const result = await analyzeMatchForCandidates(
          matchId,
          [user.faceitNick, user.faceitPlayerId],
          config.faceitApiKey
        );

        const discordMessageId = await sendMatchEmbed({
          channelId: config.discordChannelId,
          targetUserId: user.discordUserId,
          isUserTeamFirst: result.isUserTeamFirst,
          matchDetails: result.matchDetails,
          analysis: result.analysis,
          statsMeta: result.statsMeta,
        });

        const payload = {
          ok: true,
          matchId: result.matchDetails.matchId,
          deliveryMode: "dm",
          isUserTeamFirst: result.isUserTeamFirst,
          matchedFaction: result.matchedFaction,
          swapped: result.swapped,
          teams: {
            faction1: result.matchDetails.faction1,
            faction2: result.matchDetails.faction2,
          },
          playersCount: result.matchDetails.players.length,
          statsMeta: result.statsMeta,
          analysis: result.analysis,
          discordMessageId,
        };

        recordUserMatchDelivered(matchId, user.discordUserId, payload);
        return payload;
      });

      try {
        const out = await promise;
        if (out && !joinedInFlight) {
          delivered += 1;
          console.log(
            `[Webhook] Wysłano analizę event=${eventName || "-"} matchId=${matchId} ` +
            `do discordUserId=${user.discordUserId} (nick=${user.faceitNick})`
          );
        }
      } catch (err) {
        console.warn(
          `[Webhook] Błąd wysyłki do ${user.discordUserId} (matchId=${matchId}): ${err.message}`
        );
      }
    }

    return res.status(200).json({
      ok: true,
      matchId,
      matchedUsers: matchedUsers.length,
      delivered,
    });
  } catch (error) {
    console.error(`[Webhook] Błąd przetwarzania matchId=${matchId}:`, error.message);
    return res.status(500).json({ ok: false, error: error.message });
  }
}
