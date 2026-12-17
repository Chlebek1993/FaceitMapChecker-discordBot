const USER_TOKEN_KEY = "userToken";
const ROOM_PATH_REGEX = /\/room\/([^/?#]+)/i;

const CS2_MAP_POOL = [
  "Ancient",
  "Anubis",
  "Dust2",
  "Inferno",
  "Mirage",
  "Nuke",
  "Cache",
  "Overpass",
];

const SETTINGS_KEYS = [
  "autoAcceptEnabled",
  "analyzerBanEnabled",
  "userBanEnabled",
  "autoMapBanMode",
  "userBannedMaps",
];

const pairStatusEl = document.getElementById("pairStatus");
const tokenFormEl = document.getElementById("tokenForm");
const tokenInputEl = document.getElementById("tokenInput");
const saveTokenBtnEl = document.getElementById("saveTokenBtn");
const manualSendBtnEl = document.getElementById("manualSendBtn");
const actionStatusEl = document.getElementById("actionStatus");

const autoAcceptToggleEl = document.getElementById("autoAcceptToggle");
const analyzerBanToggleEl = document.getElementById("analyzerBanToggle");
const userBanToggleEl = document.getElementById("userBanToggle");
const userMapsGridEl = document.getElementById("userMapsGrid");

if (new URLSearchParams(window.location.search).get("mode") === "tab") {
  document.body.classList.add("tab-mode");
}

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

function deriveAutoMapBanMode(analyzerBanEnabled, userBanEnabled) {
  if (userBanEnabled) {
    return "user";
  }
  if (analyzerBanEnabled) {
    return "analyzer";
  }
  return "off";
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

function renderUserMapsGrid(selectedMaps = []) {
  const selectedSet = new Set(
    Array.isArray(selectedMaps) ? selectedMaps.map((m) => String(m).toLowerCase()) : []
  );

  userMapsGridEl.replaceChildren();

  for (const mapName of CS2_MAP_POOL) {
    const isChecked = selectedSet.has(mapName.toLowerCase());
    const label = document.createElement("label");
    label.className = isChecked ? "map-chip checked" : "map-chip";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = mapName;
    checkbox.checked = isChecked;

    checkbox.addEventListener("change", () => {
      label.classList.toggle("checked", checkbox.checked);
      void saveSelectedUserMaps();
    });

    const text = document.createElement("span");
    text.textContent = mapName;

    label.append(checkbox, text);
    userMapsGridEl.append(label);
  }
}

async function saveSelectedUserMaps() {
  const checkedBoxes = userMapsGridEl.querySelectorAll('input[type="checkbox"]:checked');
  const userBannedMaps = Array.from(checkedBoxes).map((el) => el.value);

  try {
    await chrome.storage.local.set({ userBannedMaps });
    setActionStatus(
      userBannedMaps.length > 0
        ? `Zapisano mapy User Ban (${userBannedMaps.length}).`
        : "Wyczyszczono listę map User Ban.",
      "ok"
    );
  } catch (error) {
    setActionStatus(`Błąd zapisu map: ${error.message}`, "err");
  }
}

async function saveAutomationToggles() {
  const autoAcceptEnabled = autoAcceptToggleEl.checked;
  const analyzerBanEnabled = analyzerBanToggleEl.checked;
  const userBanEnabled = userBanToggleEl.checked;

  try {
    await chrome.storage.local.set({
      autoAcceptEnabled,
      analyzerBanEnabled,
      userBanEnabled,
      autoMapBanMode: deriveAutoMapBanMode(analyzerBanEnabled, userBanEnabled),
    });
    setActionStatus("Zapisano ustawienia automatyzacji.", "ok");
  } catch (error) {
    setActionStatus(`Błąd zapisu ustawień: ${error.message}`, "err");
  }
}

async function loadInitialState() {
  const result = await chrome.storage.local.get([USER_TOKEN_KEY, ...SETTINGS_KEYS]);

  const token = typeof result?.[USER_TOKEN_KEY] === "string"
    ? result[USER_TOKEN_KEY].trim()
    : "";
  tokenInputEl.value = token;
  renderPairStatus(token);

  autoAcceptToggleEl.checked = Boolean(result?.autoAcceptEnabled);
  analyzerBanToggleEl.checked = Boolean(result?.analyzerBanEnabled);
  userBanToggleEl.checked = Boolean(result?.userBanEnabled);
  renderUserMapsGrid(result?.userBannedMaps || []);
}

function cleanTokenInput(raw) {
  return typeof raw === "string"
    ? raw.trim().replace(/^`+|`+$/g, "").trim()
    : "";
}

async function handleTokenSubmit(event) {
  event.preventDefault();
  saveTokenBtnEl.disabled = true;

  try {
    const cleaned = cleanTokenInput(tokenInputEl.value);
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

    const inputToken = cleanTokenInput(tokenInputEl.value);
    if (inputToken) {
      const stored = await chrome.storage.local.get(USER_TOKEN_KEY);
      if (cleanTokenInput(stored?.[USER_TOKEN_KEY]) !== inputToken) {
        await chrome.storage.local.set({ [USER_TOKEN_KEY]: inputToken });
        renderPairStatus(inputToken);
      }
    }

    setActionStatus(`Wysyłanie meczu ${matchId}...`);
    const response = await chrome.runtime.sendMessage({
      type: "ANALYZE_MATCH",
      matchId,
      userToken: inputToken || undefined,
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

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (changes.autoAcceptEnabled) {
    autoAcceptToggleEl.checked = Boolean(changes.autoAcceptEnabled.newValue);
  }
  if (changes.analyzerBanEnabled) {
    analyzerBanToggleEl.checked = Boolean(changes.analyzerBanEnabled.newValue);
  }
  if (changes.userBanEnabled) {
    userBanToggleEl.checked = Boolean(changes.userBanEnabled.newValue);
  }
  if (changes.userBannedMaps) {
    renderUserMapsGrid(changes.userBannedMaps.newValue || []);
  }
});

tokenFormEl.addEventListener("submit", handleTokenSubmit);
manualSendBtnEl.addEventListener("click", handleManualSend);
autoAcceptToggleEl.addEventListener("change", () => void saveAutomationToggles());
analyzerBanToggleEl.addEventListener("change", () => void saveAutomationToggles());
userBanToggleEl.addEventListener("change", () => void saveAutomationToggles());

void loadInitialState();
