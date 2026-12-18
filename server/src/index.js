import cors from "cors";
import express from "express";
import { config, getMissingConfigVars } from "./config.js";
import { initDiscordBot, isDiscordReady, sendMatchEmbed } from "./discord.js";
import { FaceitApiError } from "./faceit.js";
import {
  analyzeMatchForCandidates,
  buildMatchDedupKey,
  getRecentChannelDelivery,
  getUserMatchDelivery,
  recordUserMatchDelivered,
  runCoalescedAnalysis,
  saveRecentChannelDelivery,
} from "./matchService.js";
import { getUserLinkByToken } from "./userLinks.js";
import { startMatchWatcher } from "./watcher.js";
import { handleFaceitWebhook } from "./webhook.js";

const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const HOST = "0.0.0.0";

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

app.post("/webhooks/faceit", handleFaceitWebhook);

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
  const force = Boolean(req.body?.force);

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
  const dedupKey = buildMatchDedupKey(matchId, targetUserId);

  console.log(
    `[POST /analyze-match] matchId=${matchId} hasToken=${hasToken} ` +
    `userLinkFound=${Boolean(userLink)} discordUserId=${targetUserId || "-"} ` +
    `detectedNick=${detectedFaceitNick || "-"} force=${force}`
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

  if (targetUserId && !force) {
    const alreadyDelivered = getUserMatchDelivery(matchId, targetUserId);
    if (alreadyDelivered) {
      console.log(
        `[POST /analyze-match] matchId=${matchId} hasToken=${hasToken} ` +
        `discordUserId=${targetUserId} deliveryMode=dm dmResult=deduplicated(user-match)`
      );
      return res.json({
        ...alreadyDelivered,
        deduplicated: true,
      });
    }
  } else if (!targetUserId) {
    const recentPayload = getRecentChannelDelivery(matchId);
    if (recentPayload) {
      console.log(
        `[POST /analyze-match] matchId=${matchId} hasToken=false ` +
        `discordUserId=- deliveryMode=channel dmResult=deduplicated(window=25s)`
      );
      return res.json({
        ...recentPayload,
        deduplicated: true,
      });
    }
  }

  try {
    const { joinedInFlight, promise } = runCoalescedAnalysis(dedupKey, async () => {
      const {
        matchDetails,
        isUserTeamFirst,
        matchedBy,
        matchedFaction,
        matchedCandidate,
        swapped,
        checkedCandidates,
        analysis,
        statsMeta,
      } = await analyzeMatchForCandidates(
        matchId,
        [userLink?.faceitNick, userLink?.faceitPlayerId, detectedFaceitNick],
        config.faceitApiKey
      );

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

      if (targetUserId) {
        recordUserMatchDelivered(matchId, targetUserId, responsePayload);
      } else {
        saveRecentChannelDelivery(matchId, responsePayload);
      }

      return responsePayload;
    });

    const resultPayload = await promise;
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

  startMatchWatcher();

  app.listen(config.port, HOST, () => {
    console.log(`[Server] Nasłuchuje na http://${HOST}:${config.port}`);
  });
}

start();
