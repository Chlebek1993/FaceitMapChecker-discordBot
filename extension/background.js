const BACKEND_URL = "https://faceit.stardle.pl";
const ANALYZE_ENDPOINT = `${BACKEND_URL.replace(/\/+$/, "")}/analyze-match`;
const ROOM_URL_REGEX = /^https?:\/\/([^/]+\.)?faceit\.com\/[^/]+\/(?:cs2\/)?room\/[^/?#]+/i;
const FACEIT_URL_REGEX = /^https?:\/\/([^/]+\.)?faceit\.com\//i;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "ANALYZE_MATCH") {
    return false;
  }

  const matchId = typeof message.matchId === "string" ? message.matchId.trim() : "";
  if (!matchId) {
    sendResponse({ ok: false, error: "Brak poprawnego matchId." });
    return false;
  }

  fetch(ANALYZE_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ matchId }),
  })
    .then(async (response) => {
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok) {
        const errorMessage =
          data?.error || `Serwer zwrócił błąd HTTP ${response.status}.`;
        sendResponse({ ok: false, status: response.status, error: errorMessage, data });
        return;
      }

      sendResponse({ ok: true, status: response.status, data });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        error: `Nie udało się połączyć z ${ANALYZE_ENDPOINT}: ${error.message}`,
      });
    });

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
