(() => {
  if (window.__faceitDiscordAnalyzerLoaded) {
    return;
  }
  window.__faceitDiscordAnalyzerLoaded = true;

  const HOST_ID = "faceit-discord-analyzer-root";
  const ROOM_PATH_REGEX = /\/room\/([^/?#]+)/i;
  const SESSION_STORAGE_KEY = "faceitDiscordAnalyzerSentMatches";

  let currentUrl = window.location.href;
  let currentMatchId = null;
  let isLoading = false;
  let statusResetTimer = null;

  const autoAttemptedMatchIds = new Set();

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
   * Best-effort helper to read the logged-in FACEIT nickname from nav/sidebar links or Web Storage.
   * Never throws; returns null if unavailable.
   */
  function detectLoggedInFaceitNick() {
    try {
      const navSelectors = [
        'header a[href*="/players/"]',
        'nav a[href*="/players/"]',
        'aside a[href*="/players/"]',
        '[class*="header" i] a[href*="/players/"]',
        '[class*="navbar" i] a[href*="/players/"]',
        '[class*="sidebar" i] a[href*="/players/"]',
        '[data-testid*="user"] a[href*="/players/"]',
        '[data-testid*="account"] a[href*="/players/"]',
        '[data-testid*="profile"] a[href*="/players/"]',
      ];
      for (const selector of navSelectors) {
        const el = document.querySelector(selector);
        if (!el || el.closest("main")) {
          continue;
        }
        const nick = extractNickFromHref(el.getAttribute("href") || el.href);
        if (nick) {
          return nick;
        }
      }

      return (
        readNickFromStorage(window.localStorage) ||
        readNickFromStorage(window.sessionStorage)
      );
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

  function sendAnalyzeRequest(matchId, { detectedFaceitNick = null, force = false } = {}) {
    return new Promise((resolve) => {
      try {
        const message = { type: "ANALYZE_MATCH", matchId, force };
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
      if (autoAttemptedMatchIds.has(matchId) || hasSessionMatch(matchId)) {
        return;
      }
      autoAttemptedMatchIds.add(matchId);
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
      force,
    });

    setLoadingState(false);

    if (result.ok) {
      markSessionMatch(matchId);

      if (result.deduplicated) {
        setStatus("success", "Mecz był już wcześniej wysłany na Discord.");
        return;
      }

      const playersCount = result.data?.playersCount;
      const suffix = typeof playersCount === "number" ? ` (${playersCount} graczy)` : "";
      setStatus("success", `Wysłano na Discord!${suffix}`);
    } else {
      if (!force) {
        autoAttemptedMatchIds.delete(matchId);
      }
      setStatus("error", result.error || "Wystąpił błąd podczas analizy meczu.");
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
  }

  function init() {
    syncWithUrl(window.location.href);

    window.addEventListener("popstate", () => {
      syncWithUrl(window.location.href);
    });

    if ("navigation" in window && window.navigation?.addEventListener) {
      window.navigation.addEventListener("navigatesuccess", () => {
        syncWithUrl(window.location.href);
      });
    }

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === "FACEIT_URL_CHANGED") {
        syncWithUrl(message.url || window.location.href);
        return false;
      }

      if (message?.type === "USER_TOKEN_UPDATED") {
        clearSessionMatches();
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
        }
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    }

    // Polling fallback handles MAIN-world history.pushState/replaceState across Chrome & Opera.
    setInterval(() => {
      if (window.location.href !== currentUrl) {
        syncWithUrl(window.location.href);
      } else if (currentMatchId && !document.getElementById(HOST_ID)) {
        mountWidget();
      }
    }, 400);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
