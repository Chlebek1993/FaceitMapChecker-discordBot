(() => {
  if (window.__faceitDiscordAnalyzerLoaded) {
    return;
  }
  window.__faceitDiscordAnalyzerLoaded = true;

  const HOST_ID = "faceit-discord-analyzer-root";
  const ROOM_PATH_REGEX = /\/room\/([^/?#]+)/i;
  const SESSION_STORAGE_KEY = "faceitDiscordAnalyzerSentMatches";

  const AUTO_ACCEPT_COOLDOWN_MS = 8000;
  const AUTO_BAN_COOLDOWN_MS = 650;
  const MAP_BAN_RETRY_COOLDOWN_MS = 5000;
  const AUTOMATION_DEBOUNCE_MS = 180;

  const MAP_ALIASES = new Map([
    ["de_ancient", "Ancient"],
    ["ancient", "Ancient"],
    ["de_anubis", "Anubis"],
    ["anubis", "Anubis"],
    ["de_dust2", "Dust2"],
    ["de_dust_2", "Dust2"],
    ["dust2", "Dust2"],
    ["dust 2", "Dust2"],
    ["de_inferno", "Inferno"],
    ["inferno", "Inferno"],
    ["de_mirage", "Mirage"],
    ["mirage", "Mirage"],
    ["de_nuke", "Nuke"],
    ["nuke", "Nuke"],
    ["de_train", "Train"],
    ["train", "Train"],
    ["de_overpass", "Overpass"],
    ["overpass", "Overpass"],
    ["de_vertigo", "Vertigo"],
    ["vertigo", "Vertigo"],
    ["de_cache", "Cache"],
    ["cache", "Cache"],
  ]);

  let currentUrl = window.location.href;
  let currentMatchId = null;
  let isLoading = false;
  let statusResetTimer = null;
  let automationDebounceTimer = null;

  let automationSettings = {
    autoAcceptEnabled: false,
    analyzerBanEnabled: false,
    userBanEnabled: false,
    autoMapBanMode: "off",
    userBannedMaps: [],
  };

  let lastAutoAcceptAt = 0;
  let lastAutoBanAt = 0;
  const clickedAcceptButtons = new WeakSet();
  const matchAnalysisById = new Map();
  const bannedMapsAttemptedByMatch = new Map();

  const autoAttemptedMatchIds = new Set();
  const pendingAutoMatchIds = new Set();

  let buttonEl = null;
  let statusEl = null;

  /**
   * Extracts matchId from FACEIT room URLs containing /room/<matchId>
   * (e.g. /pl/cs2/room/1-..., /en/cs2/room/1-..., /en/room/1-...).
   */
  function extractMatchId(urlString) {
    try {
      const url = new URL(urlString);
      if (!url.hostname.endsWith("faceit.com")) {
        return null;
      }

      const match = url.pathname.match(ROOM_PATH_REGEX);
      if (!match || !match[1]) {
        return null;
      }

      return decodeURIComponent(match[1]).trim() || null;
    } catch {
      return null;
    }
  }

  function extractNickFromHref(href) {
    if (typeof href !== "string") {
      return null;
    }
    const match = href.match(/\/players\/([^/?#]+)/i);
    if (!match || !match[1]) {
      return null;
    }
    const nick = decodeURIComponent(match[1]).trim();
    return nick && nick.length <= 64 ? nick : null;
  }

  function findNickInObject(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 5) {
      return null;
    }

    for (const field of ["nickname", "preferred_username"]) {
      if (typeof value[field] === "string") {
        const trimmed = value[field].trim();
        if (trimmed && trimmed.length <= 64 && !/\s/.test(trimmed)) {
          return trimmed;
        }
      }
    }

    const nestedKeys = [
      "user",
      "profile",
      "account",
      "payload",
      "currentUser",
      "current_user",
      "data",
      "state",
      "auth",
      "session",
      "entities",
      "me",
    ];
    for (const key of nestedKeys) {
      if (value[key] && typeof value[key] === "object") {
        const nested = findNickInObject(value[key], depth + 1);
        if (nested) {
          return nested;
        }
      }
    }

    return null;
  }

  function extractNickFromJwt(token) {
    if (typeof token !== "string") {
      return null;
    }
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) {
      return null;
    }
    try {
      const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
      const json = atob(padded);
      const payload = JSON.parse(json);
      return findNickInObject(payload);
    } catch {
      return null;
    }
  }

  function readNickFromStorage(storage) {
    if (!storage) {
      return null;
    }

    const keyHints = [
      "user",
      "account",
      "profile",
      "auth",
      "session",
      "faceit",
      "redux",
      "persist",
      "token",
      "me",
    ];

    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key) {
        continue;
      }
      const lowerKey = key.toLowerCase();
      if (!keyHints.some((hint) => lowerKey.includes(hint))) {
        continue;
      }

      const raw = storage.getItem(key);
      if (!raw || raw.length > 100000) {
        continue;
      }

      if (raw.startsWith("eyJ")) {
        const jwtNick = extractNickFromJwt(raw);
        if (jwtNick) {
          return jwtNick;
        }
      }

      if (raw.startsWith("{") || raw.startsWith("[")) {
        try {
          const parsed = JSON.parse(raw);
          const nick = findNickInObject(parsed);
          if (nick) {
            return nick;
          }
        } catch {
          // Ignore non-JSON values.
        }
      }
    }

    return null;
  }

  /**
   * Best-effort helper to read the logged-in FACEIT nickname from Web Storage (JWT/user state)
   * first, falling back to top-level user nav links outside match/team containers.
   * Never throws; returns null if unavailable.
   */
  function detectLoggedInFaceitNick() {
    try {
      const storageNick =
        readNickFromStorage(window.localStorage) ||
        readNickFromStorage(window.sessionStorage);
      if (storageNick) {
        return storageNick;
      }

      const navSelectors = [
        'header a[href*="/players/"]',
        'nav a[href*="/players/"]',
        '[data-testid*="user"] a[href*="/players/"]',
        '[data-testid*="account"] a[href*="/players/"]',
        '[data-testid*="profile"] a[href*="/players/"]',
      ];
      const excludedContainerSelector =
        'main, [class*="match" i], [class*="room" i], [class*="team" i], [class*="roster" i]';

      for (const selector of navSelectors) {
        const el = document.querySelector(selector);
        if (!el || el.closest(excludedContainerSelector)) {
          continue;
        }
        const nick = extractNickFromHref(el.getAttribute("href") || el.href);
        if (nick) {
          return nick;
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  async function waitForFaceitNick(maxAttempts = 2, delayMs = 250) {
    let nick = detectLoggedInFaceitNick();
    for (let attempt = 0; !nick && attempt < maxAttempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      nick = detectLoggedInFaceitNick();
    }
    return nick;
  }

  function hasSessionMatch(matchId) {
    try {
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) {
        return false;
      }
      const list = JSON.parse(raw);
      return Array.isArray(list) && list.includes(matchId);
    } catch {
      return false;
    }
  }

  function markSessionMatch(matchId) {
    try {
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list : [];
      if (!next.includes(matchId)) {
        next.push(matchId);
        window.sessionStorage.setItem(
          SESSION_STORAGE_KEY,
          JSON.stringify(next.slice(-50))
        );
      }
    } catch {
      // Ignore storage access errors.
    }
  }

  function clearSessionMatches() {
    autoAttemptedMatchIds.clear();
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
  }

  function clearStatusTimer() {
    if (statusResetTimer !== null) {
      clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }
  }

  function setStatus(type, message) {
    if (!statusEl || !buttonEl) {
      return;
    }

    clearStatusTimer();

    if (!type || !message) {
      statusEl.hidden = true;
      statusEl.textContent = "";
      statusEl.dataset.state = "";
      return;
    }

    statusEl.hidden = false;
    statusEl.textContent = message;
    statusEl.dataset.state = type;

    if (type === "success") {
      statusResetTimer = setTimeout(() => {
        if (!isLoading) {
          setStatus(null, "");
        }
      }, 6000);
    }
  }

  function setLoadingState(loading) {
    isLoading = loading;
    if (!buttonEl) {
      return;
    }

    buttonEl.disabled = loading;
    buttonEl.textContent = loading
      ? "Analizowanie..."
      : "Analizuj mapy (Discord)";
  }

  async function getStoredUserToken() {
    try {
      if (!chrome.storage?.local) {
        return "";
      }
      const res = await chrome.storage.local.get("userToken");
      const raw = res?.userToken;
      return typeof raw === "string"
        ? raw.trim().replace(/^`+|`+$/g, "").trim()
        : "";
    } catch {
      return "";
    }
  }

  function buildSessionMatchKey(matchId, userToken) {
    return `${matchId}::${(userToken || "anon").toUpperCase()}`;
  }

  function sendAnalyzeRequest(
    matchId,
    { detectedFaceitNick = null, userToken = "", force = false } = {}
  ) {
    return new Promise((resolve) => {
      try {
        const message = { type: "ANALYZE_MATCH", matchId, force };
        if (userToken) {
          message.userToken = userToken;
        }
        if (detectedFaceitNick) {
          message.detectedFaceitNick = detectedFaceitNick;
        }

        chrome.runtime.sendMessage(
          message,
          (response) => {
            if (chrome.runtime.lastError) {
              resolve({
                ok: false,
                error: chrome.runtime.lastError.message || "Błąd komunikacji z wtyczką.",
              });
              return;
            }
            resolve(response || { ok: false, error: "Brak odpowiedzi z background script." });
          }
        );
      } catch (error) {
        resolve({
          ok: false,
          error: error?.message || "Nie udało się wysłać wiadomości do wtyczki.",
        });
      }
    });
  }

  async function runAnalysis(matchId, { force = false } = {}) {
    if (!matchId) {
      if (force) {
        setStatus("error", "Nie wykryto match_id w adresie URL.");
      }
      return;
    }

    if (!force) {
      if (pendingAutoMatchIds.has(matchId)) {
        return;
      }
      pendingAutoMatchIds.add(matchId);
    }

    try {
      const userToken = await getStoredUserToken();
      const sessionKey = buildSessionMatchKey(matchId, userToken);

      if (!force) {
        if (
          autoAttemptedMatchIds.has(sessionKey) ||
          hasSessionMatch(sessionKey) ||
          (!userToken && hasSessionMatch(matchId))
        ) {
          return;
        }
        autoAttemptedMatchIds.add(sessionKey);
      }

      if (isLoading && !force) {
        return;
      }

      const detectedFaceitNick = force
        ? detectLoggedInFaceitNick()
        : await waitForFaceitNick();

      setLoadingState(true);
      setStatus(
        "loading",
        force
          ? `Wysyłanie meczu ${matchId}...`
          : `Automatyczna analiza meczu ${matchId}...`
      );

      const result = await sendAnalyzeRequest(matchId, {
        detectedFaceitNick,
        userToken,
        force,
      });

      setLoadingState(false);

      if (result.ok) {
        markSessionMatch(sessionKey);

        if (result.data?.analysis) {
          matchAnalysisById.set(matchId, result.data.analysis);
          scheduleAutomationCheck();
        }

        if (result.deduplicated) {
          setStatus("success", "Mecz był już wcześniej wysłany na Discord.");
          return;
        }

        const playersCount = result.data?.playersCount;
        const targetLabel = result.data?.deliveryMode === "dm" ? "na DM" : "na kanał";
        const suffix = typeof playersCount === "number" ? ` (${playersCount} graczy)` : "";
        setStatus("success", `Wysłano ${targetLabel}!${suffix}`);
      } else {
        if (!force) {
          autoAttemptedMatchIds.delete(sessionKey);
        }
        setStatus("error", result.error || "Wystąpił błąd podczas analizy meczu.");
      }
    } finally {
      pendingAutoMatchIds.delete(matchId);
    }
  }

  async function handleAnalyzeClick() {
    if (isLoading) {
      return;
    }

    const matchId = extractMatchId(window.location.href) || currentMatchId;
    await runAnalysis(matchId, { force: true });
  }

  function createWidget() {
    const existing = document.getElementById(HOST_ID);
    if (existing) {
      return existing;
    }

    const host = document.createElement("div");
    host.id = HOST_ID;

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
      }

      .wrapper {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 8px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }

      .status {
        max-width: 300px;
        padding: 8px 12px;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.4;
        font-weight: 500;
        color: #ffffff;
        background: rgba(24, 24, 27, 0.94);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        word-break: break-word;
      }

      .status[data-state="loading"] {
        border-color: rgba(255, 85, 0, 0.65);
        color: #ffd7c2;
      }

      .status[data-state="success"] {
        border-color: rgba(34, 197, 94, 0.7);
        background: rgba(20, 45, 28, 0.95);
        color: #bbf7d0;
      }

      .status[data-state="error"] {
        border-color: rgba(239, 68, 68, 0.75);
        background: rgba(55, 20, 22, 0.95);
        color: #fecaca;
      }

      .btn {
        appearance: none;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 10px;
        padding: 10px 16px;
        background: #ff5500;
        color: #ffffff;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.01em;
        cursor: pointer;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
        transition: background-color 0.15s ease, transform 0.1s ease, opacity 0.15s ease;
      }

      .btn:hover:not(:disabled) {
        background: #ff6a1f;
      }

      .btn:active:not(:disabled) {
        transform: translateY(1px);
      }

      .btn:disabled {
        opacity: 0.7;
        cursor: wait;
      }
    `;

    const wrapper = document.createElement("div");
    wrapper.className = "wrapper";

    statusEl = document.createElement("div");
    statusEl.className = "status";
    statusEl.hidden = true;

    buttonEl = document.createElement("button");
    buttonEl.type = "button";
    buttonEl.className = "btn";
    buttonEl.textContent = "Analizuj mapy (Discord)";
    buttonEl.addEventListener("click", handleAnalyzeClick);

    wrapper.append(statusEl, buttonEl);
    shadow.append(style, wrapper);

    return host;
  }

  function mountWidget() {
    const target = document.body || document.documentElement;
    if (!target) {
      return;
    }

    const host = createWidget();
    if (!host.isConnected) {
      target.appendChild(host);
    }
  }

  function unmountWidget() {
    clearStatusTimer();
    isLoading = false;
    buttonEl = null;
    statusEl = null;

    const existing = document.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }
  }

  function normalizeCs2MapName(rawText) {
    if (typeof rawText !== "string") {
      return null;
    }

    const cleaned = rawText.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
    if (!cleaned) {
      return null;
    }

    if (MAP_ALIASES.has(cleaned)) {
      return MAP_ALIASES.get(cleaned);
    }

    const underscoreKey = cleaned.replace(/\s+/g, "_");
    if (MAP_ALIASES.has(underscoreKey)) {
      return MAP_ALIASES.get(underscoreKey);
    }

    return null;
  }

  function extractSingleMapNameFromText(rawText) {
    if (typeof rawText !== "string" || !rawText.trim()) {
      return null;
    }

    const found = new Set();
    const lower = rawText.toLowerCase();
    const patterns = [
      { map: "Ancient", regex: /\b(de_)?ancient\b/i },
      { map: "Anubis", regex: /\b(de_)?anubis\b/i },
      { map: "Dust2", regex: /\b(de_)?dust\s?_?2\b/i },
      { map: "Inferno", regex: /\b(de_)?inferno\b/i },
      { map: "Mirage", regex: /\b(de_)?mirage\b/i },
      { map: "Nuke", regex: /\b(de_)?nuke\b/i },
      { map: "Train", regex: /\b(de_)?train\b/i },
      { map: "Overpass", regex: /\b(de_)?overpass\b/i },
      { map: "Vertigo", regex: /\b(de_)?vertigo\b/i },
      { map: "Cache", regex: /\b(de_)?cache\b/i },
    ];

    for (const item of patterns) {
      if (item.regex.test(lower)) {
        found.add(item.map);
      }
    }

    if (found.size !== 1) {
      return null;
    }
    return [...found][0];
  }

  function isElementInteractable(el) {
    if (!el || !el.isConnected) {
      return false;
    }
    if (el.closest(`#${HOST_ID}`)) {
      return false;
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") {
      return false;
    }

    try {
      if (typeof window.getComputedStyle === "function") {
        const style = window.getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.pointerEvents === "none" ||
          style.opacity === "0"
        ) {
          return false;
        }
      }
      if (typeof el.getBoundingClientRect === "function") {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return false;
        }
      }
    } catch {
      // Ignore layout/style read errors in non-standard environments.
    }

    return true;
  }

  function getNormalizedElementText(el) {
    const text = (el?.innerText || el?.textContent || "").trim().replace(/\s+/g, " ");
    return text;
  }

  function isCookieConsentButton(el, textLower) {
    if (
      /cookie|wszystk|all|privacy|terms|zgadzam|polityk/i.test(textLower)
    ) {
      return true;
    }
    return Boolean(
      el.closest('#onetrust-banner-sdk, [id*="cookie" i], [class*="cookie" i], [aria-label*="cookie" i]')
    );
  }

  function findAutoAcceptButton() {
    const candidates = document.querySelectorAll('button, [role="button"]');
    const exactAcceptLabels = new Set([
      "accept",
      "accept match",
      "akceptuj",
      "akceptuj mecz",
      "zaakceptuj",
    ]);

    for (const el of candidates) {
      if (!isElementInteractable(el)) {
        continue;
      }

      const text = getNormalizedElementText(el);
      const textLower = text.toLowerCase();
      const ariaLower = (el.getAttribute("aria-label") || "").trim().toLowerCase();
      const testIdLower = (el.getAttribute("data-testid") || "").trim().toLowerCase();

      if (isCookieConsentButton(el, `${textLower} ${ariaLower}`)) {
        continue;
      }

      if (
        testIdLower.includes("accept-match") ||
        testIdLower === "accept" ||
        el.closest('[data-testid*="match-ready" i]')
      ) {
        if (
          exactAcceptLabels.has(textLower) ||
          textLower === "ready" ||
          textLower === "gotowy" ||
          ariaLower.includes("accept") ||
          ariaLower.includes("akceptuj")
        ) {
          return el;
        }
      }

      if (exactAcceptLabels.has(textLower) || exactAcceptLabels.has(ariaLower)) {
        return el;
      }

      const dialog = el.closest('[role="dialog"], [aria-modal="true"]');
      if (dialog) {
        const dialogText = getNormalizedElementText(dialog).toLowerCase();
        if (
          /\b(match|mecz|ready|gotow|queue|kolejk)\b/i.test(dialogText) &&
          (textLower === "accept" || textLower === "akceptuj" || textLower === "ready")
        ) {
          return el;
        }
      }
    }

    return null;
  }

  function tryAutoAccept() {
    if (!automationSettings.autoAcceptEnabled) {
      return false;
    }

    const now = Date.now();
    if (now - lastAutoAcceptAt < AUTO_ACCEPT_COOLDOWN_MS) {
      return false;
    }

    const acceptBtn = findAutoAcceptButton();
    if (!acceptBtn || clickedAcceptButtons.has(acceptBtn)) {
      return false;
    }

    clickedAcceptButtons.add(acceptBtn);
    lastAutoAcceptAt = now;
    acceptBtn.click();

    if (statusEl && buttonEl) {
      setStatus("success", "Auto-accept: zaakceptowano mecz!");
    }
    return true;
  }

  function resolveMapForBanButton(btn) {
    const ownHint = [
      getNormalizedElementText(btn),
      btn.getAttribute("aria-label") || "",
      btn.getAttribute("data-testid") || "",
      btn.getAttribute("title") || "",
    ].join(" ");

    const directMap = extractSingleMapNameFromText(ownHint);
    if (directMap) {
      return directMap;
    }

    let node = btn.parentElement;
    for (let depth = 0; node && depth < 4; depth += 1) {
      const cardText = getNormalizedElementText(node);
      if (cardText.length <= 160) {
        const cardMap = extractSingleMapNameFromText(cardText);
        if (cardMap) {
          return cardMap;
        }
      }
      node = node.parentElement;
    }

    return null;
  }

  function hasBanContextAroundButton(btn) {
    const ownHint = [
      getNormalizedElementText(btn),
      btn.getAttribute("aria-label") || "",
      btn.getAttribute("data-testid") || "",
    ].join(" ");

    if (/\b(unban|banned|zbanowana|picked|wybrana)\b/i.test(ownHint)) {
      return false;
    }

    if (/\b(ban|zbanuj|veto)\b/i.test(ownHint)) {
      return !/\bpick\b/i.test(ownHint);
    }

    let node = btn.parentElement;
    for (let depth = 0; node && depth < 5; depth += 1) {
      const sectionText = getNormalizedElementText(node);
      if (sectionText.length > 0 && sectionText.length <= 400) {
        if (
          /\b(ban|banning|zbanuj|banowanie|veto)\b/i.test(sectionText) &&
          !/\b(pick|wybierz)\b/i.test(sectionText)
        ) {
          return true;
        }
      }
      node = node.parentElement;
    }

    return false;
  }

  function findBannableMapsInDom() {
    const mapToButton = new Map();
    const candidates = document.querySelectorAll('button, [role="button"]');

    for (const btn of candidates) {
      if (!isElementInteractable(btn)) {
        continue;
      }

      if (!hasBanContextAroundButton(btn)) {
        continue;
      }

      const mapName = resolveMapForBanButton(btn);
      if (!mapName || mapToButton.has(mapName)) {
        continue;
      }

      mapToButton.set(mapName, btn);
    }

    return mapToButton;
  }

  function extractEntryAdvantageScore(entry) {
    if (!entry || typeof entry !== "object") {
      return 0;
    }
    if (typeof entry.advantageScore === "number" && Number.isFinite(entry.advantageScore)) {
      return entry.advantageScore;
    }
    if (typeof entry.score === "number" && Number.isFinite(entry.score)) {
      return entry.score;
    }
    const wr1 = entry?.team1?.winRate;
    const wr2 = entry?.team2?.winRate;
    if (typeof wr1 === "number" && typeof wr2 === "number") {
      return wr1 - wr2;
    }
    return 0;
  }

  /**
   * Builds map ban priority from worst (red/bans) through neutral (yellow) to best (green/topPicks).
   */
  function buildAnalyzerBanOrder(analysis) {
    if (!analysis || typeof analysis !== "object") {
      return [];
    }

    const ordered = [];
    const seen = new Set();
    const addSorted = (list) => {
      if (!Array.isArray(list)) {
        return;
      }
      const sorted = [...list].sort(
        (a, b) => extractEntryAdvantageScore(a) - extractEntryAdvantageScore(b)
      );
      for (const item of sorted) {
        const name = normalizeCs2MapName(item?.map || item?.name || "");
        if (name && !seen.has(name)) {
          seen.add(name);
          ordered.push(name);
        }
      }
    };

    if (
      Array.isArray(analysis.bans) ||
      Array.isArray(analysis.neutral) ||
      Array.isArray(analysis.topPicks)
    ) {
      addSorted(analysis.bans);
      addSorted(analysis.neutral);
      addSorted(analysis.topPicks);
    }

    if (Array.isArray(analysis.maps)) {
      addSorted(analysis.maps);
    }

    return ordered;
  }

  function getMatchBanAttemptMap(matchId) {
    let attempts = bannedMapsAttemptedByMatch.get(matchId);
    if (!attempts) {
      attempts = new Map();
      bannedMapsAttemptedByMatch.set(matchId, attempts);
    }
    return attempts;
  }

  function ensureMatchAnalysisLoaded(matchId) {
    if (!matchId || matchAnalysisById.has(matchId)) {
      return;
    }
    try {
      chrome.runtime.sendMessage(
        { type: "GET_MATCH_ANALYSIS", matchId },
        (response) => {
          if (chrome.runtime?.lastError) {
            return;
          }
          if (response?.ok && response.analysis && !matchAnalysisById.has(matchId)) {
            matchAnalysisById.set(matchId, response.analysis);
            scheduleAutomationCheck();
          }
        }
      );
    } catch {
      // Ignore messaging errors.
    }
  }

  function tryAutoMapBan() {
    if (!currentMatchId) {
      return false;
    }

    const { analyzerBanEnabled, userBanEnabled, userBannedMaps } = automationSettings;
    if (!analyzerBanEnabled && !userBanEnabled) {
      return false;
    }

    const now = Date.now();
    if (now - lastAutoBanAt < AUTO_BAN_COOLDOWN_MS) {
      return false;
    }

    const bannableMaps = findBannableMapsInDom();
    if (bannableMaps.size === 0) {
      return false;
    }

    const banCandidates = [];
    const seenCandidates = new Set();

    if (userBanEnabled && Array.isArray(userBannedMaps)) {
      for (const rawMap of userBannedMaps) {
        const mapName = normalizeCs2MapName(rawMap);
        if (mapName && !seenCandidates.has(mapName)) {
          seenCandidates.add(mapName);
          banCandidates.push({ mapName, modeLabel: "User Ban" });
        }
      }
    }

    if (analyzerBanEnabled) {
      let analysis = matchAnalysisById.get(currentMatchId);
      if (!analysis) {
        ensureMatchAnalysisLoaded(currentMatchId);
      } else {
        for (const mapName of buildAnalyzerBanOrder(analysis)) {
          if (!seenCandidates.has(mapName)) {
            seenCandidates.add(mapName);
            banCandidates.push({ mapName, modeLabel: "AnalyzerBan" });
          }
        }
      }
    }

    if (banCandidates.length === 0) {
      return false;
    }

    const attemptedForMatch = getMatchBanAttemptMap(currentMatchId);

    for (const candidate of banCandidates) {
      const btn = bannableMaps.get(candidate.mapName);
      if (!btn) {
        continue;
      }

      const lastAttempt = attemptedForMatch.get(candidate.mapName) || 0;
      if (now - lastAttempt < MAP_BAN_RETRY_COOLDOWN_MS) {
        continue;
      }

      attemptedForMatch.set(candidate.mapName, now);
      lastAutoBanAt = now;
      btn.click();

      if (statusEl && buttonEl) {
        setStatus("success", `AutoBan (${candidate.modeLabel}): ${candidate.mapName}`);
      }
      return true;
    }

    return false;
  }

  function runAutomationChecks() {
    try {
      tryAutoAccept();
      tryAutoMapBan();
    } catch {
      // Never break FACEIT page interaction on DOM edge cases.
    }
  }

  function scheduleAutomationCheck() {
    if (automationDebounceTimer !== null) {
      return;
    }
    automationDebounceTimer = setTimeout(() => {
      automationDebounceTimer = null;
      runAutomationChecks();
    }, AUTOMATION_DEBOUNCE_MS);
  }

  function applyAutomationSettings(raw = {}) {
    automationSettings = {
      autoAcceptEnabled: Boolean(raw.autoAcceptEnabled),
      analyzerBanEnabled: Boolean(raw.analyzerBanEnabled),
      userBanEnabled: Boolean(raw.userBanEnabled),
      autoMapBanMode: typeof raw.autoMapBanMode === "string" ? raw.autoMapBanMode : "off",
      userBannedMaps: Array.isArray(raw.userBannedMaps) ? raw.userBannedMaps : [],
    };
    scheduleAutomationCheck();
  }

  async function loadAutomationSettings() {
    try {
      if (!chrome.storage?.local) {
        return;
      }
      const raw = await chrome.storage.local.get([
        "autoAcceptEnabled",
        "analyzerBanEnabled",
        "userBanEnabled",
        "autoMapBanMode",
        "userBannedMaps",
      ]);
      applyAutomationSettings(raw || {});
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
  }

  function syncWithUrl(nextUrl = window.location.href) {
    currentUrl = nextUrl;
    const detectedMatchId = extractMatchId(nextUrl);

    if (!detectedMatchId) {
      currentMatchId = null;
      unmountWidget();
      return;
    }

    const matchChanged = detectedMatchId !== currentMatchId;
    currentMatchId = detectedMatchId;
    mountWidget();

    if (matchChanged) {
      if (!isLoading) {
        setStatus(null, "");
      }
      void runAnalysis(detectedMatchId, { force: false });
    }
    scheduleAutomationCheck();
  }

  function init() {
    void loadAutomationSettings();
    syncWithUrl(window.location.href);

    window.addEventListener("popstate", () => {
      syncWithUrl(window.location.href);
    });

    if ("navigation" in window && window.navigation?.addEventListener) {
      window.navigation.addEventListener("navigatesuccess", () => {
        syncWithUrl(window.location.href);
      });
    }

    if (chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") {
          return;
        }
        const relevant = [
          "autoAcceptEnabled",
          "analyzerBanEnabled",
          "userBanEnabled",
          "autoMapBanMode",
          "userBannedMaps",
        ];
        if (relevant.some((key) => Boolean(changes?.[key]))) {
          void loadAutomationSettings();
        }
      });
    }

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === "FACEIT_URL_CHANGED") {
        syncWithUrl(message.url || window.location.href);
        return false;
      }

      if (message?.type === "USER_TOKEN_UPDATED") {
        clearSessionMatches();
        matchAnalysisById.clear();
        return false;
      }

      if (message?.type === "AUTOMATION_SETTINGS_UPDATED") {
        applyAutomationSettings(message.settings || {});
        return false;
      }

      if (message?.type === "GET_MATCH_CONTEXT") {
        sendResponse({
          matchId: extractMatchId(window.location.href) || currentMatchId,
          detectedFaceitNick: detectLoggedInFaceitNick(),
        });
        return false;
      }

      return false;
    });

    if (document.documentElement) {
      const observer = new MutationObserver(() => {
        if (window.location.href !== currentUrl) {
          syncWithUrl(window.location.href);
        } else {
          scheduleAutomationCheck();
        }
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    }

    // Polling fallback handles MAIN-world history.pushState/replaceState and periodic lobby checks.
    setInterval(() => {
      if (window.location.href !== currentUrl) {
        syncWithUrl(window.location.href);
      } else {
        if (currentMatchId && !document.getElementById(HOST_ID)) {
          mountWidget();
        }
        runAutomationChecks();
      }
    }, 500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
