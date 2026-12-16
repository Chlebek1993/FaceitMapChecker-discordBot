const USER_TOKEN_KEY = "userToken";
const ROOM_PATH_REGEX = /\/room\/([^/?#]+)/i;

const pairStatusEl = document.getElementById("pairStatus");
const tokenFormEl = document.getElementById("tokenForm");
const tokenInputEl = document.getElementById("tokenInput");
const saveTokenBtnEl = document.getElementById("saveTokenBtn");
const manualSendBtnEl = document.getElementById("manualSendBtn");
const actionStatusEl = document.getElementById("actionStatus");

function maskToken(token) {
  if (!token) {
    return "";
  }
  if (token.length <= 4) {
    return token;
  }
  return `${token.slice(0, 4)}...`;
}

function renderPairStatus(token) {
  if (token) {
    pairStatusEl.className = "badge linked";
    pairStatusEl.textContent = `Połączono (token: ${maskToken(token)})`;
  } else {
    pairStatusEl.className = "badge unlinked";
    pairStatusEl.textContent = "Brak tokenu — wpisz /link na Discordzie";
  }
}

function setActionStatus(text, variant = "") {
  actionStatusEl.textContent = text;
  actionStatusEl.className = variant ? `status ${variant}` : "status";
}

function extractMatchIdFromUrl(urlString) {
  try {
    const url = new URL(urlString);
    if (!url.hostname.endsWith("faceit.com")) {
      return null;
    }
    const match = url.pathname.match(ROOM_PATH_REGEX);
    return match?.[1] ? decodeURIComponent(match[1]).trim() : null;
  } catch {
    return null;
  }
}

async function loadSavedToken() {
  const result = await chrome.storage.local.get(USER_TOKEN_KEY);
  const token = typeof result?.[USER_TOKEN_KEY] === "string"
    ? result[USER_TOKEN_KEY].trim()
    : "";

  tokenInputEl.value = token;
  renderPairStatus(token);
}

async function handleTokenSubmit(event) {
  event.preventDefault();
  saveTokenBtnEl.disabled = true;

  try {
    const cleaned = tokenInputEl.value.trim();
    tokenInputEl.value = cleaned;

    if (cleaned) {
      await chrome.storage.local.set({ [USER_TOKEN_KEY]: cleaned });
      renderPairStatus(cleaned);
      setActionStatus("Zapisano token parowania.", "ok");
    } else {
      await chrome.storage.local.remove(USER_TOKEN_KEY);
      renderPairStatus("");
      setActionStatus("Usunięto token — używany będzie kanał serwera.", "ok");
    }
  } catch (error) {
    setActionStatus(`Błąd zapisu tokenu: ${error.message}`, "err");
  } finally {
    saveTokenBtnEl.disabled = false;
  }
}

async function getActiveTabContext() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    return { matchId: null, detectedFaceitNick: null };
  }

  let matchId = extractMatchIdFromUrl(tab.url);
  let detectedFaceitNick = null;

  try {
    const ctx = await chrome.tabs.sendMessage(tab.id, { type: "GET_MATCH_CONTEXT" });
    if (ctx?.matchId) {
      matchId = ctx.matchId;
    }
    if (ctx?.detectedFaceitNick) {
      detectedFaceitNick = ctx.detectedFaceitNick;
    }
  } catch {
    // Content script may not be loaded on non-FACEIT tabs.
  }

  return { matchId, detectedFaceitNick };
}

async function handleManualSend() {
  manualSendBtnEl.disabled = true;
  setActionStatus("Sprawdzanie aktywnej karty...");

  try {
    const { matchId, detectedFaceitNick } = await getActiveTabContext();
    if (!matchId) {
      setActionStatus("Otwórz pokój meczu FACEIT (/room/...), aby wysłać analizę.", "err");
      return;
    }

    setActionStatus(`Wysyłanie meczu ${matchId}...`);
    const response = await chrome.runtime.sendMessage({
      type: "ANALYZE_MATCH",
      matchId,
      detectedFaceitNick,
      force: true,
    });

    if (response?.ok) {
      const modeLabel = response.data?.deliveryMode === "dm" ? "na DM" : "na kanał";
      setActionStatus(`Wysłano analizę ${modeLabel}!`, "ok");
    } else {
      setActionStatus(response?.error || "Nie udało się wysłać analizy.", "err");
    }
  } catch (error) {
    setActionStatus(error?.message || "Błąd komunikacji z wtyczką.", "err");
  } finally {
    manualSendBtnEl.disabled = false;
  }
}

tokenFormEl.addEventListener("submit", handleTokenSubmit);
manualSendBtnEl.addEventListener("click", handleManualSend);

void loadSavedToken();
