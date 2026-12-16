# FACEIT Map Analyzer (Extension + Discord Server)

Wtyczka Manifest V3 (`extension/`) oraz serwer Node.js + Express + discord.js (`server/`) do analizy statystyk map CS2 z ostatnich 30 meczów każdego z 10 graczy i wysyłania rekomendacji veto na Discorda.

## Struktura

- `extension/` — wtyczka przeglądarkowa (Chrome / Opera, Manifest V3)
- `server/` — serwer HTTP (`0.0.0.0:${PORT}`) + bot Discord

## Uruchomienie serwera (`server/`)

1. Wejdź do folderu `server` i zainstaluj zależności:
   ```bash
   cd server
   npm install
   ```
2. Uzupełnij zmienne środowiskowe w `server/.env` (wzór w `server/.env.example`):
   - `FACEIT_API_KEY` — Server API Key z FACEIT Developers
   - `DISCORD_TOKEN` — token bota Discord
   - `DISCORD_CHANNEL_ID` — ID kanału tekstowego Discord
   - `PORT=3000`
3. Uruchom serwer (nasłuchuje na `0.0.0.0` oraz `process.env.PORT || 3000`):
   ```bash
   npm start
   ```

## Konfiguracja i instalacja wtyczki (`extension/`)

1. Jeśli uruchamiasz serwer na zewnętrznym hoście Linux, zmień stałą `BACKEND_URL` na samej górze pliku `extension/background.js` (domyślnie `http://localhost:3000`) i w razie potrzeby dodaj ten adres do `host_permissions` w `extension/manifest.json`.
2. Otwórz `chrome://extensions` (Chrome) lub `opera://extensions` (Opera).
3. Włącz **Tryb dewelopera** (Developer mode).
4. Kliknij **Załaduj rozpakowane** (Load unpacked) i wskaż folder `extension/`.
5. Wejdź do pokoju meczowego FACEIT (`https://www.faceit.com/*/cs2/room/*` lub `https://www.faceit.com/*/room/*`) i kliknij przycisk **Analizuj mapy (Discord)** w prawym dolnym rogu.
