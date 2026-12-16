const BACKEND_URL = "https://faceit.stardle.pl";
const ANALYZE_ENDPOINT = `${BACKEND_URL.replace(/\/+$/, "")}/analyze-match`;
const ROOM_URL_REGEX = /^https?:\/\/([^/]+\.)?faceit\.com\/.*\/room\/[^/?#]+/i;
const FACEIT_URL_REGEX = /^https?:\/\/([^/]+\.)?faceit\.com\//i;

const STORAGE_KEY = "analyzedMatches";
const MAX_STORED_MATCHES = 200;
const MATCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const inFlightRequests = new Map();

async function getAnalyzedMatches() {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const stored = result?.[STORAGE_KEY];
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

async function hasMatchBeenAnalyzed(matchId) {
  const matches = await getAnalyzedMatches();
  const timestamp = matches[matchId];
  if (typeof timestamp !== "number") {
    return false;
  }

  return Date.now() - timestamp <= MATCH_TTL_MS;
}

async function markMatchAnalyzed(matchId) {
  try {
    const matches = await getAnalyzedMatches();
    const now = Date.now();
    matches[matchId] = now;

    const validEntries = Object.entries(matches)
      .filter(([, ts]) => typeof ts === "number" && now - ts <= MATCH_TTL_MS)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_STORED_MATCHES);

    await chrome.storage.local.set({
      [STORAGE_KEY]: Object.fromEntries(validEntries),
    });
  } catch {
    // Non-fatal if storage write fails.
  }
}

async function postAnalyzeMatch(matchId) {
  try {
    const response = await fetch(ANALYZE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ matchId }),
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const errorMessage =
        data?.error || `Serwer zwrócił błąd HTTP ${response.status}.`;
      return { ok: false, status: response.status, error: errorMessage, data };
    }

    await markMatchAnalyzed(matchId);
    return { ok: true, status: response.status, deduplicated: false, data };
  } catch (error) {
    return {
      ok: false,
      error: `Nie udało się połączyć z ${ANALYZE_ENDPOINT}: ${error.message}`,
    };
  }
}

async function handleAnalyzeMatch(matchId, { force = false } = {}) {
  if (!force && (await hasMatchBeenAnalyzed(matchId))) {
    return { ok: true, deduplicated: true };
  }

  if (inFlightRequests.has(matchId)) {
    return inFlightRequests.get(matchId);
  }

  const requestPromise = postAnalyzeMatch(matchId).finally(() => {
    inFlightRequests.delete(matchId);
  });

  inFlightRequests.set(matchId, requestPromise);
  return requestPromise;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "ANALYZE_MATCH") {
    return false;
  }

  const matchId = typeof message.matchId === "string" ? message.matchId.trim() : "";
  if (!matchId) {
    sendResponse({ ok: false, error: "Brak poprawnego matchId." });
    return false;
  }

  const force = Boolean(message.force);
  handleAnalyzeMatch(matchId, { force }).then(sendResponse);

  return true;
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const currentUrl = changeInfo.url || (changeInfo.status === "complete" ? tab?.url : null);
  if (!currentUrl || !FACEIT_URL_REGEX.test(currentUrl)) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(tabId, {
      type: "FACEIT_URL_CHANGED",
      url: currentUrl,
    });
  } catch {
    if (!ROOM_URL_REGEX.test(currentUrl)) {
      return;
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      });
    } catch {
      // Tab might have closed or navigated away before injection completed.
    }
  }
});
