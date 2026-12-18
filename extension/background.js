const BACKEND_URL = "https://faceit.stardle.pl";
const ANALYZE_ENDPOINT = `${BACKEND_URL.replace(/\/+$/, "")}/analyze-match`;
const ROOM_URL_REGEX = /^https?:\/\/([^/]+\.)?faceit\.com\/.*\/room\/[^/?#]+/i;
const FACEIT_URL_REGEX = /^https?:\/\/([^/]+\.)?faceit\.com\//i;

const STORAGE_KEY = "analyzedMatches";
const ANALYSES_STORAGE_KEY = "matchAnalyses";
const USER_TOKEN_KEY = "userToken";
const MAX_STORED_MATCHES = 200;
const MAX_STORED_ANALYSES = 20;
const MATCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ANALYSIS_TTL_MS = 24 * 60 * 60 * 1000;

const SETTINGS_DEFAULTS = {
  autoAcceptEnabled: false,
  analyzerBanEnabled: false,
  userBanEnabled: false,
  autoMapBanMode: "off",
  userBannedMaps: [],
};

const MENU_IDS = {
  AUTO_ACCEPT: "auto-accept-game",
  MAP_BAN_PARENT: "auto-map-ban-parent",
  MAP_BAN_ANALYZER: "auto-map-ban-analyzer",
  MAP_BAN_USER: "auto-map-ban-user",
  MAP_BAN_SEPARATOR: "auto-map-ban-separator",
  MAP_BAN_CONFIGURE: "auto-map-ban-configure-maps",
};

const inFlightRequests = new Map();
let menuSetupQueue = Promise.resolve();

function deriveAutoMapBanMode(analyzerBanEnabled, userBanEnabled) {
  if (userBanEnabled) {
    return "user";
  }
  if (analyzerBanEnabled) {
    return "analyzer";
  }
  return "off";
}

function normalizeSettings(raw = {}) {
  const analyzerBanEnabled = Boolean(raw.analyzerBanEnabled);
  const userBanEnabled = Boolean(raw.userBanEnabled);
  const userBannedMaps = Array.isArray(raw.userBannedMaps)
    ? raw.userBannedMaps.filter((m) => typeof m === "string" && m.trim().length > 0)
    : [];

  return {
    autoAcceptEnabled: Boolean(raw.autoAcceptEnabled),
    analyzerBanEnabled,
    userBanEnabled,
    autoMapBanMode: deriveAutoMapBanMode(analyzerBanEnabled, userBanEnabled),
    userBannedMaps,
  };
}

async function getAutomationSettings() {
  try {
    const raw = await chrome.storage.local.get(Object.keys(SETTINGS_DEFAULTS));
    return normalizeSettings({ ...SETTINGS_DEFAULTS, ...raw });
  } catch {
    return { ...SETTINGS_DEFAULTS };
  }
}

async function ensureDefaultSettingsStored() {
  try {
    const existing = await chrome.storage.local.get(Object.keys(SETTINGS_DEFAULTS));
    const missing = {};
    for (const [key, defaultValue] of Object.entries(SETTINGS_DEFAULTS)) {
      if (existing[key] === undefined) {
        missing[key] = defaultValue;
      }
    }
    if (Object.keys(missing).length > 0) {
      await chrome.storage.local.set(missing);
    }
  } catch {
    // Non-fatal if storage init fails.
  }
}

function createContextMenuItem(options) {
  return new Promise((resolve) => {
    chrome.contextMenus.create(options, () => {
      // Read lastError to avoid unchecked runtime errors during service worker restarts.
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

function updateContextMenuItem(id, options) {
  return new Promise((resolve) => {
    chrome.contextMenus.update(id, options, () => {
      const err = chrome.runtime.lastError;
      resolve(!err);
    });
  });
}

function removeAllContextMenus() {
  return new Promise((resolve) => {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

function setupContextMenus() {
  if (!chrome.contextMenus) {
    return Promise.resolve();
  }

  menuSetupQueue = menuSetupQueue.then(async () => {
    const settings = await getAutomationSettings();
    await removeAllContextMenus();

    await createContextMenuItem({
      id: MENU_IDS.AUTO_ACCEPT,
      type: "checkbox",
      title: "Auto-accept game",
      checked: settings.autoAcceptEnabled,
      contexts: ["action"],
    });

    await createContextMenuItem({
      id: MENU_IDS.MAP_BAN_PARENT,
      type: "normal",
      title: "AutoMapBan",
      contexts: ["action"],
    });

    await createContextMenuItem({
      id: MENU_IDS.MAP_BAN_ANALYZER,
      parentId: MENU_IDS.MAP_BAN_PARENT,
      type: "checkbox",
      title: "AnalyzerBan",
      checked: settings.analyzerBanEnabled,
      contexts: ["action"],
    });

    await createContextMenuItem({
      id: MENU_IDS.MAP_BAN_USER,
      parentId: MENU_IDS.MAP_BAN_PARENT,
      type: "checkbox",
      title: "User Ban",
      checked: settings.userBanEnabled,
      contexts: ["action"],
    });

    await createContextMenuItem({
      id: MENU_IDS.MAP_BAN_SEPARATOR,
      parentId: MENU_IDS.MAP_BAN_PARENT,
      type: "separator",
      contexts: ["action"],
    });

    await createContextMenuItem({
      id: MENU_IDS.MAP_BAN_CONFIGURE,
      parentId: MENU_IDS.MAP_BAN_PARENT,
      type: "normal",
      title: "Konfiguruj mapy (User Ban)...",
      contexts: ["action"],
    });
  });

  return menuSetupQueue;
}

async function syncContextMenuStates(settings) {
  if (!chrome.contextMenus) {
    return;
  }

  const okAccept = await updateContextMenuItem(MENU_IDS.AUTO_ACCEPT, {
    checked: settings.autoAcceptEnabled,
  });
  const okAnalyzer = await updateContextMenuItem(MENU_IDS.MAP_BAN_ANALYZER, {
    checked: settings.analyzerBanEnabled,
  });
  const okUser = await updateContextMenuItem(MENU_IDS.MAP_BAN_USER, {
    checked: settings.userBanEnabled,
  });

  if (!okAccept || !okAnalyzer || !okUser) {
    await setupContextMenus();
  }
}

async function notifyFaceitTabs(message) {
  try {
    const tabs = await chrome.tabs.query({ url: "*://*.faceit.com/*" });
    await Promise.allSettled(
      tabs.map((tab) =>
        tab.id ? chrome.tabs.sendMessage(tab.id, message) : Promise.resolve()
      )
    );
  } catch {
    // Ignore tab query errors.
  }
}

async function openUserBanConfiguration() {
  if (chrome.action && typeof chrome.action.openPopup === "function") {
    try {
      await chrome.action.openPopup();
      return;
    } catch {
      // Fallback to opening popup.html in a tab when browser doesn't support openPopup().
    }
  }

  const url = chrome.runtime.getURL("popup.html?mode=tab#user-ban");
  await chrome.tabs.create({ url });
}

if (chrome.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener(async () => {
    await ensureDefaultSettingsStored();
    await setupContextMenus();
  });
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener(async (info) => {
    if (info.menuItemId === MENU_IDS.MAP_BAN_CONFIGURE) {
      await openUserBanConfiguration();
      return;
    }

    const current = await getAutomationSettings();

    if (info.menuItemId === MENU_IDS.AUTO_ACCEPT) {
      const next = {
        autoAcceptEnabled:
          typeof info.checked === "boolean" ? info.checked : !current.autoAcceptEnabled,
      };
      await chrome.storage.local.set(next);
      return;
    }

    if (info.menuItemId === MENU_IDS.MAP_BAN_ANALYZER) {
      const analyzerBanEnabled =
        typeof info.checked === "boolean" ? info.checked : !current.analyzerBanEnabled;
      await chrome.storage.local.set({
        analyzerBanEnabled,
        autoMapBanMode: deriveAutoMapBanMode(analyzerBanEnabled, current.userBanEnabled),
      });
      return;
    }

    if (info.menuItemId === MENU_IDS.MAP_BAN_USER) {
      const userBanEnabled =
        typeof info.checked === "boolean" ? info.checked : !current.userBanEnabled;
      await chrome.storage.local.set({
        userBanEnabled,
        autoMapBanMode: deriveAutoMapBanMode(current.analyzerBanEnabled, userBanEnabled),
      });
    }
  });
}

function cleanUserToken(raw) {
  return typeof raw === "string"
    ? raw.trim().replace(/^`+|`+$/g, "").trim()
    : "";
}

async function getStoredUserToken() {
  try {
    const result = await chrome.storage.local.get(USER_TOKEN_KEY);
    return cleanUserToken(result?.[USER_TOKEN_KEY]);
  } catch {
    return "";
  }
}

async function clearAnalyzedMatches() {
  try {
    await chrome.storage.local.remove([STORAGE_KEY, ANALYSES_STORAGE_KEY]);
  } catch {
    // Non-fatal if storage remove fails.
  }
}

async function getAnalyzedMatches() {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const stored = result?.[STORAGE_KEY];
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

function getEntryTimestamp(entry) {
  if (typeof entry === "number") {
    return entry;
  }
  if (entry && typeof entry === "object" && typeof entry.timestamp === "number") {
    return entry.timestamp;
  }
  return null;
}

function buildDedupKey(matchId, userToken) {
  const tokenPart = cleanUserToken(userToken).toUpperCase() || "anon";
  return `${matchId}::${tokenPart}`;
}

async function hasMatchBeenAnalyzed(matchId, userToken) {
  const matches = await getAnalyzedMatches();
  const dedupKey = buildDedupKey(matchId, userToken);
  const entry = matches[dedupKey] ?? (!userToken ? matches[matchId] : null);
  const timestamp = getEntryTimestamp(entry);
  if (timestamp === null || Date.now() - timestamp > MATCH_TTL_MS) {
    return false;
  }

  // Do not let an old pre-token (channel) entry block DM delivery once userToken is set.
  const entryHadToken = Boolean(
    entry && typeof entry === "object" && entry.hasUserToken
  );
  if (Boolean(userToken) && !entryHadToken) {
    return false;
  }

  return true;
}

async function markMatchAnalyzed(matchId, { userToken = "" } = {}) {
  try {
    const matches = await getAnalyzedMatches();
    const now = Date.now();
    const dedupKey = buildDedupKey(matchId, userToken);
    matches[dedupKey] = { timestamp: now, hasUserToken: Boolean(userToken) };

    const validEntries = Object.entries(matches)
      .filter(([, value]) => {
        const ts = getEntryTimestamp(value);
        return ts !== null && now - ts <= MATCH_TTL_MS;
      })
      .sort((a, b) => (getEntryTimestamp(b[1]) || 0) - (getEntryTimestamp(a[1]) || 0))
      .slice(0, MAX_STORED_MATCHES);

    await chrome.storage.local.set({
      [STORAGE_KEY]: Object.fromEntries(validEntries),
    });
  } catch {
    // Non-fatal if storage write fails.
  }
}

async function getCachedMatchAnalysis(matchId) {
  try {
    const result = await chrome.storage.local.get(ANALYSES_STORAGE_KEY);
    const stored = result?.[ANALYSES_STORAGE_KEY];
    const entry = stored && typeof stored === "object" ? stored[matchId] : null;
    if (!entry || typeof entry.updatedAt !== "number") {
      return null;
    }
    if (Date.now() - entry.updatedAt > ANALYSIS_TTL_MS) {
      return null;
    }
    return entry.analysis || null;
  } catch {
    return null;
  }
}

async function saveCachedMatchAnalysis(matchId, analysis) {
  if (!analysis || typeof analysis !== "object") {
    return;
  }

  try {
    const result = await chrome.storage.local.get(ANALYSES_STORAGE_KEY);
    const stored = result?.[ANALYSES_STORAGE_KEY];
    const map = stored && typeof stored === "object" ? { ...stored } : {};
    const now = Date.now();
    map[matchId] = { analysis, updatedAt: now };

    const validEntries = Object.entries(map)
      .filter(([, item]) => typeof item?.updatedAt === "number" && now - item.updatedAt <= ANALYSIS_TTL_MS)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_STORED_ANALYSES);

    await chrome.storage.local.set({
      [ANALYSES_STORAGE_KEY]: Object.fromEntries(validEntries),
    });
  } catch {
    // Non-fatal if storage write fails.
  }
}

async function postAnalyzeMatch(
  matchId,
  { detectedFaceitNick = null, userToken: explicitToken = "", force = false } = {}
) {
  try {
    const storedToken = await getStoredUserToken();
    const userToken = storedToken || cleanUserToken(explicitToken);
    const payload = { matchId };

    if (userToken) {
      payload.userToken = userToken;
    }
    if (typeof detectedFaceitNick === "string" && detectedFaceitNick.trim()) {
      payload.detectedFaceitNick = detectedFaceitNick.trim();
    }
    if (force) {
      payload.force = true;
    }

    const response = await fetch(ANALYZE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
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

    await markMatchAnalyzed(matchId, { userToken });
    if (data?.analysis) {
      await saveCachedMatchAnalysis(matchId, data.analysis);
    }
    return { ok: true, status: response.status, deduplicated: false, data };
  } catch (error) {
    return {
      ok: false,
      error: `Nie udało się połączyć z ${ANALYZE_ENDPOINT}: ${error.message}`,
    };
  }
}

async function handleAnalyzeMatch(
  matchId,
  { detectedFaceitNick = null, userToken: explicitToken = "", force = false } = {}
) {
  const storedToken = await getStoredUserToken();
  const effectiveToken = storedToken || cleanUserToken(explicitToken);
  const dedupKey = buildDedupKey(matchId, effectiveToken);

  if (!force && (await hasMatchBeenAnalyzed(matchId, effectiveToken))) {
    const cachedAnalysis = await getCachedMatchAnalysis(matchId);
    return {
      ok: true,
      deduplicated: true,
      data: cachedAnalysis
        ? { analysis: cachedAnalysis, deliveryMode: effectiveToken ? "dm" : "channel" }
        : { deliveryMode: effectiveToken ? "dm" : "channel" },
    };
  }

  if (inFlightRequests.has(dedupKey)) {
    return inFlightRequests.get(dedupKey);
  }

  const requestPromise = postAnalyzeMatch(matchId, {
    detectedFaceitNick,
    userToken: effectiveToken,
    force,
  }).finally(() => {
    inFlightRequests.delete(dedupKey);
  });

  inFlightRequests.set(dedupKey, requestPromise);
  return requestPromise;
}

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (changes?.[USER_TOKEN_KEY]) {
    await clearAnalyzedMatches();
    await notifyFaceitTabs({ type: "USER_TOKEN_UPDATED" });
  }

  const settingsChanged = Object.keys(SETTINGS_DEFAULTS).some((key) =>
    Boolean(changes?.[key])
  );
  if (settingsChanged) {
    const settings = await getAutomationSettings();
    await syncContextMenuStates(settings);
    await notifyFaceitTabs({
      type: "AUTOMATION_SETTINGS_UPDATED",
      settings,
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) {
    return false;
  }

  if (message.type === "GET_MATCH_ANALYSIS") {
    const matchId = typeof message.matchId === "string" ? message.matchId.trim() : "";
    if (!matchId) {
      sendResponse({ ok: false, analysis: null });
      return false;
    }
    getCachedMatchAnalysis(matchId).then((analysis) => {
      sendResponse({ ok: true, analysis });
    });
    return true;
  }

  if (message.type !== "ANALYZE_MATCH") {
    return false;
  }

  const matchId = typeof message.matchId === "string" ? message.matchId.trim() : "";
  if (!matchId) {
    sendResponse({ ok: false, error: "Brak poprawnego matchId." });
    return false;
  }

  const detectedFaceitNick =
    typeof message.detectedFaceitNick === "string"
      ? message.detectedFaceitNick.trim()
      : null;
  const userToken = cleanUserToken(message.userToken);
  const force = Boolean(message.force);

  handleAnalyzeMatch(matchId, { detectedFaceitNick, userToken, force }).then(sendResponse);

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

void ensureDefaultSettingsStored().then(() => setupContextMenus());
