import cors from "cors";
import express from "express";
import { analyzeMatchMaps } from "./analyzer.js";
import { config, getMissingConfigVars } from "./config.js";
import { initDiscordBot, isDiscordReady, sendMatchEmbed } from "./discord.js";
import {
  FaceitApiError,
  fetchMatchTeamsAndPlayers,
  fetchPlayersStatsBatch,
} from "./faceit.js";
import { getUserLinkByToken, orientMatchDetailsForPlayer } from "./userLinks.js";

const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const HOST = "0.0.0.0";
const SERVER_DEDUP_WINDOW_MS = 25 * 1000;

const inFlightAnalyses = new Map();
const recentDeliveries = new Map();

function getRecentDelivery(dedupKey) {
  const entry = recentDeliveries.get(dedupKey);
  if (!entry) {
    return null;
  }
  if (Date.now() - entry.createdAt > SERVER_DEDUP_WINDOW_MS) {
    recentDeliveries.delete(dedupKey);
    return null;
  }
  return entry.payload;
}

function saveRecentDelivery(dedupKey, payload) {
  const now = Date.now();
  recentDeliveries.set(dedupKey, { createdAt: now, payload });

  if (recentDeliveries.size > 200) {
    for (const [key, item] of recentDeliveries.entries()) {
      if (now - item.createdAt > SERVER_DEDUP_WINDOW_MS) {
        recentDeliveries.delete(key);
      }
    }
  }
}

const app = express();

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    discordReady: isDiscordReady(),
    missingEnv: getMissingConfigVars(),
  });
});

app.post("/analyze-match", async (req, res) => {
  const rawMatchId = req.body?.matchId;
  const matchId = typeof rawMatchId === "string" ? rawMatchId.trim() : "";

  if (!matchId || !MATCH_ID_REGEX.test(matchId)) {
    return res.status(400).json({
      ok: false,
      error: "Nieprawidłowy lub brakujący parametr matchId.",
    });
  }

  const rawUserToken = req.body?.userToken;
  const userToken = typeof rawUserToken === "string"
    ? rawUserToken.trim().replace(/^`+|`+$/g, "").trim()
    : "";
  const hasToken = userToken.length > 0;
  const rawDetectedNick = req.body?.detectedFaceitNick;
  const detectedFaceitNick =
    typeof rawDetectedNick === "string" ? rawDetectedNick.trim() : "";

  let userLink = null;
  if (hasToken) {
    userLink = getUserLinkByToken(userToken);
    if (!userLink) {
      console.warn(
        `[POST /analyze-match] matchId=${matchId} hasToken=true userLinkFound=false discordUserId=- dmResult=rejected(unknown-token)`
      );
      return res.status(404).json({
        ok: false,
        error: "Nieprawidłowy lub nieznany userToken. Użyj /link na Discordzie, aby wygenerować token.",
      });
    }
  }

  const targetUserId = userLink?.discordUserId || null;
  const dedupKey = `${matchId}::${targetUserId || "channel"}`;

  console.log(
    `[POST /analyze-match] matchId=${matchId} hasToken=${hasToken} ` +
    `userLinkFound=${Boolean(userLink)} discordUserId=${targetUserId || "-"} ` +
    `detectedNick=${detectedFaceitNick || "-"}`
  );

  const missingEnv = getMissingConfigVars().filter(
    (varName) => !(targetUserId && varName === "DISCORD_CHANNEL_ID")
  );
  if (missingEnv.length > 0) {
    return res.status(500).json({
      ok: false,
      error: `Brak wymaganych zmiennych w .env: ${missingEnv.join(", ")}`,
    });
  }

  const recentPayload = getRecentDelivery(dedupKey);
  if (recentPayload) {
    console.log(
      `[POST /analyze-match] matchId=${matchId} hasToken=${hasToken} ` +
      `discordUserId=${targetUserId || "-"} deliveryMode=${recentPayload.deliveryMode} ` +
      `dmResult=deduplicated(window=25s)`
    );
    return res.json({
      ...recentPayload,
      deduplicated: true,
    });
  }

  try {
    let pendingPromise = inFlightAnalyses.get(dedupKey);
    const joinedInFlight = Boolean(pendingPromise);

    if (!pendingPromise) {
      pendingPromise = (async () => {
        const startedAt = Date.now();
        const rawMatchDetails = await fetchMatchTeamsAndPlayers(matchId, config.faceitApiKey);
        const {
          matchDetails,
          isUserTeamFirst,
          matchedBy,
          matchedFaction,
          matchedCandidate,
          swapped,
          checkedCandidates,
        } = orientMatchDetailsForPlayer(rawMatchDetails, [
          userLink?.faceitNick,
          detectedFaceitNick,
        ]);

        const statsBatch = await fetchPlayersStatsBatch(
          matchDetails.players,
          config.faceitApiKey,
          { limit: 30 }
        );

        const analysis = analyzeMatchMaps({
          faction1: matchDetails.faction1,
          faction2: matchDetails.faction2,
          playerStatsById: statsBatch.byPlayerId,
        });

        const statsMeta = {
          total: statsBatch.total,
          succeeded: statsBatch.succeeded,
          failed: statsBatch.failed,
          cacheHits: statsBatch.cacheHits,
          durationMs: Date.now() - startedAt,
        };

        const discordMessageId = await sendMatchEmbed({
          channelId: config.discordChannelId,
          targetUserId,
          isUserTeamFirst,
          matchDetails,
          analysis,
          statsMeta,
        });

        const deliveryMode = targetUserId ? "dm" : "channel";
        console.log(
          `[POST /analyze-match] matchId=${matchId} hasToken=${hasToken} ` +
          `userLinkFound=${Boolean(userLink)} discordUserId=${targetUserId || "-"} ` +
          `deliveryMode=${deliveryMode} dmResult=${targetUserId ? "sent" : "skipped(no-token)"} ` +
          `checkedCandidates=${JSON.stringify(checkedCandidates)} ` +
          `matchedFaction=${matchedFaction} swapped=${swapped} ` +
          `matchedBy=${matchedBy || "-"} matchedCandidate=${matchedCandidate || "-"} ` +
          `isUserTeamFirst=${isUserTeamFirst} teams=${matchDetails.faction1.name} vs ${matchDetails.faction2.name}`
        );

        const responsePayload = {
          ok: true,
          matchId: matchDetails.matchId,
          deliveryMode,
          isUserTeamFirst,
          matchedFaction,
          swapped,
          teams: {
            faction1: matchDetails.faction1,
            faction2: matchDetails.faction2,
          },
          playersCount: matchDetails.players.length,
          statsMeta,
          analysis,
          discordMessageId,
        };

        saveRecentDelivery(dedupKey, responsePayload);
        return responsePayload;
      })().finally(() => {
        inFlightAnalyses.delete(dedupKey);
      });

      inFlightAnalyses.set(dedupKey, pendingPromise);
    }

    const resultPayload = await pendingPromise;
    return res.json(
      joinedInFlight ? { ...resultPayload, deduplicated: true } : resultPayload
    );
  } catch (error) {
    const statusCode =
      error instanceof FaceitApiError
        ? error.statusCode
        : error?.statusCode || 500;

    console.error(
      `[POST /analyze-match] Błąd matchId=${matchId} hasToken=${hasToken} ` +
      `userLinkFound=${Boolean(userLink)} discordUserId=${targetUserId || "-"} ` +
      `dmResult=${targetUserId ? `failed(code=${error?.discordCode || error?.code || statusCode})` : "skipped(no-token)"}:`,
      error.message
    );

    return res.status(statusCode).json({
      ok: false,
      error: error.message || "Wewnętrzny błąd serwera.",
    });
  }
});

async function start() {
  const missingEnv = getMissingConfigVars();
  if (missingEnv.length > 0) {
    console.warn(
      `[Config] Uzupełnij zmienne w server/.env: ${missingEnv.join(", ")}`
    );
  }

  if (config.discordToken) {
    initDiscordBot(config.discordToken).catch(() => {
      // Error already logged in initDiscordBot; HTTP server remains up to report clear 503s.
    });
  }

  app.listen(config.port, HOST, () => {
    console.log(`[Server] Nasłuchuje na http://${HOST}:${config.port}`);
  });
}

start();
