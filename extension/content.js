(() => {
  if (window.__faceitDiscordAnalyzerLoaded) {
    return;
  }
  window.__faceitDiscordAnalyzerLoaded = true;

  const HOST_ID = "faceit-discord-analyzer-root";
  const ROOM_PATH_REGEX = /^\/[^/]+\/(?:cs2\/)?room\/([^/?#]+)/i;

  let currentUrl = window.location.href;
  let currentMatchId = null;
  let isLoading = false;
  let statusResetTimer = null;

  let buttonEl = null;
  let statusEl = null;

  /**
   * Extracts match_id from FACEIT room URLs:
   * - https://www.faceit.com/<lang>/cs2/room/<matchId>(/...)
   * - https://www.faceit.com/<lang>/room/<matchId>(/...)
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

  function sendAnalyzeRequest(matchId) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: "ANALYZE_MATCH", matchId },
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

  async function handleAnalyzeClick() {
    if (isLoading) {
      return;
    }

    const matchId = extractMatchId(window.location.href) || currentMatchId;
    if (!matchId) {
      setStatus("error", "Nie wykryto match_id w adresie URL.");
      return;
    }

    setLoadingState(true);
    setStatus("loading", `Wysyłanie meczu ${matchId}...`);

    const result = await sendAnalyzeRequest(matchId);

    setLoadingState(false);

    if (result.ok) {
      const playersCount = result.data?.playersCount;
      const suffix = typeof playersCount === "number" ? ` (${playersCount} graczy)` : "";
      setStatus("success", `Wysłano na Discord!${suffix}`);
    } else {
      setStatus("error", result.error || "Wystąpił błąd podczas analizy meczu.");
    }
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

    if (matchChanged && !isLoading) {
      setStatus(null, "");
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

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "FACEIT_URL_CHANGED") {
        syncWithUrl(message.url || window.location.href);
      }
    });

    // Polling fallback handles MAIN-world history.pushState/replaceState across Chrome & Opera.
    setInterval(() => {
      if (window.location.href !== currentUrl) {
        syncWithUrl(window.location.href);
      } else if (currentMatchId && !document.getElementById(HOST_ID)) {
        mountWidget();
      }
    }, 500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
