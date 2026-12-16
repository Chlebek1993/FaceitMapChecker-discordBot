export const ACTIVE_DUTY_MAPS = [
  "Ancient",
  "Anubis",
  "Dust2",
  "Inferno",
  "Mirage",
  "Nuke",
  "Train",
];

const MAP_ALIASES = new Map([
  ["de_ancient", "Ancient"],
  ["ancient", "Ancient"],
  ["de_anubis", "Anubis"],
  ["anubis", "Anubis"],
  ["de_dust2", "Dust2"],
  ["de_dust_2", "Dust2"],
  ["dust2", "Dust2"],
  ["dust_2", "Dust2"],
  ["de_inferno", "Inferno"],
  ["inferno", "Inferno"],
  ["de_mirage", "Mirage"],
  ["mirage", "Mirage"],
  ["de_nuke", "Nuke"],
  ["nuke", "Nuke"],
  ["de_train", "Train"],
  ["train", "Train"],
  ["de_vertigo", "Vertigo"],
  ["vertigo", "Vertigo"],
  ["de_overpass", "Overpass"],
  ["overpass", "Overpass"],
  ["de_cache", "Cache"],
  ["cache", "Cache"],
  ["de_cobblestone", "Cobblestone"],
  ["de_cbble", "Cobblestone"],
  ["cobblestone", "Cobblestone"],
]);

const MIN_RELIABLE_GAMES = 10;
const TOP_PICK_THRESHOLD = 6;
const BAN_THRESHOLD = -6;

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Normalizes FACEIT CS2 map identifiers (e.g. "de_mirage" -> "Mirage").
 */
export function normalizeMapName(rawMap) {
  if (typeof rawMap !== "string") {
    return null;
  }

  const trimmed = rawMap.trim();
  if (!trimmed) {
    return null;
  }

  const normalizedKey = trimmed.toLowerCase().replace(/\s+/g, "_");
  if (MAP_ALIASES.has(normalizedKey)) {
    return MAP_ALIASES.get(normalizedKey);
  }

  const withoutPrefix = trimmed.replace(/^(de|cs|ar)_/i, "");
  return withoutPrefix
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function aggregateTeamMapStats(players, playerStatsById) {
  const byMap = new Map();

  for (const player of players) {
    const items = playerStatsById.get(player.player_id) || [];
    const seenMapsForPlayer = new Set();

    for (const item of items) {
      const stats = item?.stats;
      const mapName = normalizeMapName(stats?.Map);
      if (!mapName) {
        continue;
      }

      let bucket = byMap.get(mapName);
      if (!bucket) {
        bucket = {
          games: 0,
          wins: 0,
          kdSum: 0,
          kdCount: 0,
          playerIds: new Set(),
        };
        byMap.set(mapName, bucket);
      }

      bucket.games += 1;
      if (String(stats?.Result) === "1") {
        bucket.wins += 1;
      }

      const kd = Number.parseFloat(stats?.["K/D Ratio"]);
      if (Number.isFinite(kd)) {
        bucket.kdSum += kd;
        bucket.kdCount += 1;
      }

      if (!seenMapsForPlayer.has(mapName)) {
        seenMapsForPlayer.add(mapName);
        bucket.playerIds.add(player.player_id);
      }
    }
  }

  return byMap;
}

function summarizeBucket(bucket) {
  if (!bucket || bucket.games === 0) {
    return {
      games: 0,
      wins: 0,
      winRate: 0,
      avgKd: null,
      playersWithGames: 0,
    };
  }

  return {
    games: bucket.games,
    wins: bucket.wins,
    winRate: round1((bucket.wins / bucket.games) * 100),
    avgKd: bucket.kdCount > 0 ? round2(bucket.kdSum / bucket.kdCount) : null,
    playersWithGames: bucket.playerIds.size,
  };
}

/**
 * Computes Advantage Score from `ourTeam` perspective:
 * - Uses Win Rate deviation from 50% per team weighted by sample reliability min(1, games / 10).
 * - Prevents 1-2 lucky matches from distorting top picks or bans.
 */
function calculateAdvantageScore(ourStats, enemyStats) {
  const ourWeight = Math.min(1, ourStats.games / MIN_RELIABLE_GAMES);
  const enemyWeight = Math.min(1, enemyStats.games / MIN_RELIABLE_GAMES);

  const ourEffectiveWr = ourStats.games > 0 ? ourStats.winRate : 50;
  const enemyEffectiveWr = enemyStats.games > 0 ? enemyStats.winRate : 50;

  const ourEdge = (ourEffectiveWr - 50) * ourWeight;
  const enemyEdge = (enemyEffectiveWr - 50) * enemyWeight;

  return {
    advantageScore: round1(ourEdge - enemyEdge),
    ourConfidence: round2(ourWeight),
    enemyConfidence: round2(enemyWeight),
  };
}

/**
 * Analyzes recent CS2 map stats for both teams and categorizes maps into TOP_PICK, NEUTRAL, and BAN.
 */
export function analyzeMatchMaps({ faction1, faction2, playerStatsById }) {
  const team1Buckets = aggregateTeamMapStats(faction1.players, playerStatsById);
  const team2Buckets = aggregateTeamMapStats(faction2.players, playerStatsById);

  const allMaps = [...ACTIVE_DUTY_MAPS];
  const activeSet = new Set(ACTIVE_DUTY_MAPS);

  const extraMaps = new Set([...team1Buckets.keys(), ...team2Buckets.keys()]);
  for (const mapName of [...extraMaps].sort()) {
    if (!activeSet.has(mapName)) {
      allMaps.push(mapName);
    }
  }

  const maps = allMaps.map((mapName) => {
    const team1 = summarizeBucket(team1Buckets.get(mapName));
    const team2 = summarizeBucket(team2Buckets.get(mapName));
    const { advantageScore, ourConfidence, enemyConfidence } =
      calculateAdvantageScore(team1, team2);

    let category = "NEUTRAL";
    if (advantageScore >= TOP_PICK_THRESHOLD) {
      category = "TOP_PICK";
    } else if (advantageScore <= BAN_THRESHOLD) {
      category = "BAN";
    }

    return {
      map: mapName,
      isActiveDuty: activeSet.has(mapName),
      category,
      advantageScore,
      confidence: {
        team1: ourConfidence,
        team2: enemyConfidence,
      },
      team1,
      team2,
    };
  });

  const sortedMaps = [...maps].sort((a, b) => b.advantageScore - a.advantageScore);
  const topPicks = sortedMaps.filter((m) => m.category === "TOP_PICK");
  const neutral = sortedMaps.filter((m) => m.category === "NEUTRAL");
  const bans = sortedMaps
    .filter((m) => m.category === "BAN")
    .sort((a, b) => a.advantageScore - b.advantageScore);

  return {
    referenceTeam: faction1.name,
    opponentTeam: faction2.name,
    minReliableGames: MIN_RELIABLE_GAMES,
    maps: sortedMaps,
    topPicks,
    neutral,
    bans,
  };
}
