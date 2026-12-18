import { getSavedUserLanguage } from "./userLangs.js";

export const LANGUAGE_OPTIONS = [
  { code: "en", emoji: "🇬🇧", label: "English" },
  { code: "de", emoji: "🇩🇪", label: "Deutsch" },
  { code: "ru", emoji: "🇷🇺", label: "Русский" },
  { code: "uk", emoji: "🇺🇦", label: "Українська" },
  { code: "es", emoji: "🇪🇸", label: "Español" },
  { code: "fr", emoji: "🇫🇷", label: "Français" },
  { code: "it", emoji: "🇮🇹", label: "Italiano" },
  { code: "cs", emoji: "🇨🇿", label: "Čeština" },
  { code: "sv", emoji: "🇸🇪", label: "Svenska" },
  { code: "no", emoji: "🇳🇴", label: "Norsk" },
  { code: "nl", emoji: "🇳🇱", label: "Nederlands" },
  { code: "pl", emoji: "🇵🇱", label: "Polski" },
];

const SUPPORTED_CODES = new Set(LANGUAGE_OPTIONS.map((l) => l.code));

export const LANGUAGE_PROMPT_TEXT = [
  "🇵🇱 **Wybierz flagę ze swoim językiem**",
  "🇬🇧 **Choose the flag with your language**",
  "🇩🇪 **Wähle die Flagge mit deiner Sprache**",
  "🇷🇺 **Выберите флаг со своим языком**",
].join("\n");

export function normalizeLangCode(rawCode) {
  if (typeof rawCode !== "string") {
    return null;
  }
  const lower = rawCode.trim().toLowerCase();
  if (SUPPORTED_CODES.has(lower)) {
    return lower;
  }
  const base = lower.split(/[-_]/)[0];
  if (base === "nb" || base === "nn") {
    return "no";
  }
  if (SUPPORTED_CODES.has(base)) {
    return base;
  }
  return null;
}

export function resolveUserLanguage(discordUserId, discordLocale = null) {
  const saved = getSavedUserLanguage(discordUserId);
  if (saved && SUPPORTED_CODES.has(saved)) {
    return saved;
  }
  const fromLocale = normalizeLangCode(discordLocale);
  return fromLocale || "en";
}

const TRANSLATIONS = {
  en: {
    guideTitle: "FACEIT Map Analyzer — Bot Guide",
    guideDesc:
      "The bot automatically analyzes CS2 map stats from the last 30 matches of all 10 players and suggests the best picks and bans.",
    guideField1Name: "1. Link your FACEIT account (/link)",
    guideField1Val:
      "Run `/link faceit_nick:YourNick` anywhere on Discord (works via User-Install) or in DM with the bot.\n" +
      "If you don't share a server with the bot and can't receive DMs, send any DM message to the bot first to open the chat.",
    guideField2Name: "2. Automatic match alerts (/auto)",
    guideField2Val:
      "Once linked, the bot automatically detects your new FACEIT matches and sends a map analysis straight to your DMs.\n" +
      "Toggle alerts anytime with `/auto status:on` or `/auto status:off`.",
    guideField3Name: "3. Manual check anytime (/mecz)",
    guideField3Val:
      "Run `/mecz` anytime to analyze your current (or latest) CS2 match on FACEIT with team-oriented advantage scores.",
    guideField4Name: "4. Unlink / opt out (/unlink)",
    guideField4Val:
      "Want to stop receiving notifications and remove your linked nick? Run `/unlink` anytime.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "You haven't linked a FACEIT account yet. Run `/link faceit_nick:YourNick` first.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Linked your Discord account with FACEIT nick **${nick}**!\n` +
      `Automatic match notifications (\`/auto\`): **${auto ? "ON" : "OFF"}**.\n` +
      "When you join a new FACEIT match, I'll send the map analysis here in DM. You can also run `/mecz` anytime or opt out with `/unlink`.",
    linkSavedNew: ({ nick }) => `✅ Linked your account with FACEIT nick **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Updated your linked FACEIT nick to **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Verified FACEIT profile (\`${playerId}\`) • auto alerts: **${auto ? "ON" : "OFF"}** (\`/auto on|off\`).`,
    linkNotVerified:
      "⚠️ Could not find this exact nick in the FACEIT API yet (check spelling or try again later).",
    linkDmOk: "📩 Sent a welcome message to your DMs.",
    linkDmFail:
      "⚠️ **Note:** Could not send a test DM (no mutual server with DMs enabled or no prior chat with the bot).\n" +
      "👉 Open the bot's profile -> **Message** and send anything (or run `/link` directly in DM) to unlock DMs.",
    linkReplyFoot:
      "When you enter a new match, map analysis will arrive in your DMs (`/mecz` works anytime, `/unlink` opts out).",
    unlinkDone: ({ nick }) =>
      `✅ Unlinked your FACEIT account (**${nick}**). Automatic match notifications have been stopped. You can link again anytime with \`/link\`.`,
    unlinkNone: "ℹ️ Your Discord account is not currently linked to any FACEIT nick.",
    autoOn: ({ nick }) =>
      `✅ Automatic DM match notifications for **${nick}** are now **ON** (use \`/unlink\` to opt out completely).`,
    autoOff: ({ nick }) =>
      `🔕 Automatic DM match notifications for **${nick}** are now **OFF** (you can still use \`/mecz\` or \`/unlink\`).`,
    meczNoKey: "Server `FACEIT_API_KEY` is not configured.",
    meczPlayerNotFound: ({ nick }) =>
      `Player **${nick}** was not found in the FACEIT API. Check spelling and update via \`/link\`.`,
    meczNoMatches: ({ nick }) => `No recent CS2 matches found for **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Active match (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Latest match (${status || "finished"}):`,
    embedTitle: ({ team1, team2 }) => `Map Analysis: ${team1} vs ${team2}`,
    embedYourTeam: " (Your team)",
    embedGame: "Game",
    embedRegion: "Region",
    embedSample: ({ ok, total }) => `Sample: **${ok}/${total}** players (last 30 matches)`,
    embedPerspective: "Advantage perspective",
    embedTopPicks: "🟢 TOP PICKS",
    embedNeutral: "🟡 NEUTRAL",
    embedBan: "🔴 BAN",
    embedNoMaps: "_No maps in this category_",
    embedRoster: ({ team }) => `Roster: ${team}`,
    embedNoPlayers: "No players",
    embedFooterOptOut: "Use /unlink to opt out • Cache TTL 15 min",
  },
  pl: {
    guideTitle: "FACEIT Map Analyzer — Instrukcja bota",
    guideDesc:
      "Bot automatycznie analizuje statystyki map CS2 z ostatnich 30 meczów wszystkich 10 graczy i podpowiada picki oraz bany.",
    guideField1Name: "1. Powiązanie konta (/link)",
    guideField1Val:
      "Wpisz `/link faceit_nick:TwojNick` wszędzie na Discordzie (działa jako User-Install) lub w prywatnej wiadomości z botem.\n" +
      "Jeśli nie dzielisz z botem serwera i nie dostajesz DM, napisz do niego dowolną wiadomość prywatną, aby otworzyć czat.",
    guideField2Name: "2. Automatyczne powiadomienia (/auto)",
    guideField2Val:
      "Po powiązaniu konta bot sam wykrywa Twoje nowe mecze na FACEIT i wysyła gotową analizę map prosto na DM.\n" +
      "Możesz w każdej chwili przełączyć powiadomienia komendą `/auto status:on` lub `/auto status:off`.",
    guideField3Name: "3. Ręczna analiza w dowolnym momencie (/mecz)",
    guideField3Val:
      "Wpisz `/mecz`, aby natychmiast sprawdzić swój aktualny (lub ostatni) mecz CS2 na FACEIT z przewagą wyliczoną dla Twojej drużyny.",
    guideField4Name: "4. Wypisanie się / odłączenie konta (/unlink)",
    guideField4Val:
      "Chcesz przestać dostawać powiadomienia i usunąć swój nick z bota? Wpisz `/unlink` w dowolnym momencie.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Nie masz jeszcze powiązanego konta FACEIT. Najpierw użyj `/link faceit_nick:TwojNick`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Powiązano konto Discord z nickiem FACEIT **${nick}**!\n` +
      `Automatyczne powiadomienia o meczach (\`/auto\`): **${auto ? "ON" : "OFF"}**.\n` +
      "Gdy wejdziesz do nowego meczu na FACEIT, wyślę analizę map tutaj na DM. W dowolnej chwili możesz też użyć `/mecz` lub wypisać się komendą `/unlink`.",
    linkSavedNew: ({ nick }) => `✅ Powiązano konto z nickiem **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Zaktualizowano powiązanie dla nicku **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Zweryfikowano profil FACEIT (\`${playerId}\`) • auto-powiadomienia: **${auto ? "włączone" : "wyłączone"}** (\`/auto on|off\`).`,
    linkNotVerified:
      "⚠️ Nie znaleziono jeszcze dokładnie takiego nicku w FACEIT API (sprawdź wielkość liter/pisownię lub spróbuj ponownie później).",
    linkDmOk: "📩 Wysłano wiadomość powitalną na Twoje DM.",
    linkDmFail:
      "⚠️ **Uwaga:** Bot nie mógł wysłać do Ciebie wiadomości testowej na DM (brak wspólnego serwera z włączonymi DM lub brak wcześniejszej rozmowy z botem).\n" +
      "👉 Kliknij profil bota -> **Wiadomość** i wyślij do niego dowolną wiadomość (albo użyj `/link` bezpośrednio w DM z botem), aby odblokować otrzymywanie analiz.",
    linkReplyFoot:
      "Po wejściu do nowego meczu otrzymasz analizę map na DM (` /mecz ` działa zawsze, `/unlink` usuwa powiązanie).",
    unlinkDone: ({ nick }) =>
      `✅ Odłączono konto FACEIT (**${nick}**). Automatyczne powiadomienia zostały zatrzymane. Możesz wrócić w dowolnej chwili komendą \`/link\`.`,
    unlinkNone: "ℹ️ Twoje konto Discord nie jest obecnie powiązane z żadnym nickiem FACEIT.",
    autoOn: ({ nick }) =>
      `✅ Automatyczne powiadomienia DM o nowych meczach dla **${nick}** zostały **włączone** (wypisz się przez \`/unlink\`).`,
    autoOff: ({ nick }) =>
      `🔕 Automatyczne powiadomienia DM dla **${nick}** zostały **wyłączone** (nadal możesz używać \`/mecz\` lub \`/unlink\`).`,
    meczNoKey: "Serwer nie ma skonfigurowanego klucza `FACEIT_API_KEY`.",
    meczPlayerNotFound: ({ nick }) =>
      `Nie znaleziono gracza **${nick}** w FACEIT API. Sprawdź pisownię i zaktualizuj nick przez \`/link\`.`,
    meczNoMatches: ({ nick }) => `Brak ostatnich meczów CS2 dla gracza **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Aktywny mecz (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Ostatni mecz (${status || "zakończony"}):`,
    embedTitle: ({ team1, team2 }) => `Analiza Map: ${team1} vs ${team2}`,
    embedYourTeam: " (Twoja drużyna)",
    embedGame: "Gra",
    embedRegion: "Region",
    embedSample: ({ ok, total }) => `Próba: **${ok}/${total}** graczy (ost. 30 meczów)`,
    embedPerspective: "Perspektywa przewagi",
    embedTopPicks: "🟢 TOP PICKI",
    embedNeutral: "🟡 NEUTRALNE",
    embedBan: "🔴 DO ZBANOWANIA",
    embedNoMaps: "_Brak map w tej kategorii_",
    embedRoster: ({ team }) => `Skład: ${team}`,
    embedNoPlayers: "Brak graczy",
    embedFooterOptOut: "Wpisz /unlink aby się wypisać • Cache TTL 15 min",
  },
  de: {
    guideTitle: "FACEIT Map Analyzer — Bot-Anleitung",
    guideDesc:
      "Der Bot analysiert automatisch CS2-Map-Statistiken aus den letzten 30 Matches aller 10 Spieler und empfiehlt Picks & Bans.",
    guideField1Name: "1. FACEIT-Konto verknüpfen (/link)",
    guideField1Val:
      "Nutze `/link faceit_nick:DeinNick` überall auf Discord (User-Install) oder direkt per DM mit dem Bot.\n" +
      "Falls ihr keinen gemeinsamen Server habt, sende dem Bot zuerst eine beliebige DM-Nachricht, um den Chat zu öffnen.",
    guideField2Name: "2. Automatische Benachrichtigungen (/auto)",
    guideField2Val:
      "Nach dem Verknüpfen erkennt der Bot neue FACEIT-Matches automatisch und sendet die Map-Analyse per DM.\n" +
      "Mit `/auto status:on` oder `/auto status:off` jederzeit umschaltbar.",
    guideField3Name: "3. Manuelle Analyse jederzeit (/mecz)",
    guideField3Val:
      "Nutze `/mecz`, um dein aktuelles (oder letztes) CS2-Match auf FACEIT sofort zu analysieren.",
    guideField4Name: "4. Verknüpfung aufheben (/unlink)",
    guideField4Val:
      "Keine Benachrichtigungen mehr gewünscht? Nutze jederzeit `/unlink`, um dein Konto zu entfernen.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Dein FACEIT-Konto ist noch nicht verknüpft. Nutze zuerst `/link faceit_nick:DeinNick`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Dein Discord-Konto wurde mit **${nick}** verknüpft!\n` +
      `Automatische Match-Benachrichtigungen (\`/auto\`): **${auto ? "ON" : "OFF"}**.\n` +
      "Sobald ein neues FACEIT-Match startet, erhältst du hier die Analyse. Mit `/unlink` kannst du dich jederzeit abmelden.",
    linkSavedNew: ({ nick }) => `✅ Konto mit **${nick}** verknüpft!`,
    linkSavedUpdate: ({ nick }) => `✅ Verknüpften Nickname auf **${nick}** aktualisiert:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 FACEIT-Profil verifiziert (\`${playerId}\`) • Auto-Benachrichtigungen: **${auto ? "EIN" : "AUS"}** (\`/auto on|off\`).`,
    linkNotVerified:
      "⚠️ Dieser Nickname wurde in der FACEIT-API noch nicht gefunden (bitte Schreibweise prüfen).",
    linkDmOk: "📩 Willkommensnachricht per DM gesendet.",
    linkDmFail:
      "⚠️ **Hinweis:** Test-DM konnte nicht gesendet werden. Öffne das Bot-Profil -> **Nachricht** und schreibe ihm kurz, um DMs freizuschalten.",
    linkReplyFoot:
      "Bei einem neuen Match kommt die Analyse per DM (`/mecz` jederzeit, `/unlink` zum Abmelden).",
    unlinkDone: ({ nick }) =>
      `✅ Verknüpfung mit **${nick}** entfernt. Automatische Benachrichtigungen wurden gestoppt.`,
    unlinkNone: "ℹ️ Dein Discord-Konto ist aktuell mit keinem FACEIT-Nickname verknüpft.",
    autoOn: ({ nick }) =>
      `✅ Automatische DM-Benachrichtigungen für **${nick}** sind jetzt **EIN** (\`/unlink\` zum Abmelden).`,
    autoOff: ({ nick }) =>
      `🔕 Automatische DM-Benachrichtigungen für **${nick}** sind jetzt **AUS** (\`/mecz\` & \`/unlink\` bleiben verfügbar).`,
    meczNoKey: "`FACEIT_API_KEY` ist auf dem Server nicht konfiguriert.",
    meczPlayerNotFound: ({ nick }) =>
      `Spieler **${nick}** wurde in der FACEIT-API nicht gefunden. Prüfe `/link`.`,
    meczNoMatches: ({ nick }) => `Keine aktuellen CS2-Matches für **${nick}** gefunden.`,
    meczLiveHeader: ({ status }) => `🔴 Aktives Match (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Letztes Match (${status || "beendet"}):`,
    embedTitle: ({ team1, team2 }) => `Map-Analyse: ${team1} vs ${team2}`,
    embedYourTeam: " (Dein Team)",
    embedGame: "Spiel",
    embedRegion: "Region",
    embedSample: ({ ok, total }) => `Stichprobe: **${ok}/${total}** Spieler (letzte 30 Matches)`,
    embedPerspective: "Vorteilsperspektive",
    embedTopPicks: "🟢 TOP PICKS",
    embedNeutral: "🟡 NEUTRAL",
    embedBan: "🔴 BANNEN",
    embedNoMaps: "_Keine Maps in dieser Kategorie_",
    embedRoster: ({ team }) => `Team: ${team}`,
    embedNoPlayers: "Keine Spieler",
    embedFooterOptOut: "Nutze /unlink zum Abmelden • Cache TTL 15 Min.",
  },
  ru: {
    guideTitle: "FACEIT Map Analyzer — Инструкция бота",
    guideDesc:
      "Бот автоматически анализирует статистику карт CS2 за последние 30 матчей всех 10 игроков и подсказывает пики и баны.",
    guideField1Name: "1. Привязка аккаунта (/link)",
    guideField1Val:
      "Введите `/link faceit_nick:ВашНик` в любом месте Discord (работает как User-Install) или в ЛС с ботом.\n" +
      "Если у вас нет общего сервера с ботом, напишите ему любое личное сообщение, чтобы открыть диалог.",
    guideField2Name: "2. Авто-уведомления (/auto)",
    guideField2Val:
      "После привязки бот сам находит новые матчи FACEIT и отправляет разбор карт прямо в ЛС.\n" +
      "Переключайте уведомления в любой момент: `/auto status:on` или `/auto status:off`.",
    guideField3Name: "3. Ручной разбор (/mecz)",
    guideField3Val:
      "Введите `/mecz` в любой момент, чтобы проанализировать ваш активный или последний матч CS2 на FACEIT.",
    guideField4Name: "4. Отвязать аккаунт (/unlink)",
    guideField4Val:
      "Чтобы отписаться от уведомлений и удалить привязку, используйте команду `/unlink`.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Аккаунт FACEIT еще не привязан. Сначала введите `/link faceit_nick:ВашНик`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Аккаунт Discord привязан к нику FACEIT **${nick}**!\n` +
      `Авто-уведомления о матчах (\`/auto\`): **${auto ? "ON" : "OFF"}**.\n` +
      "При входе в новый матч анализ карт придет сюда в ЛС. Отписаться можно командой `/unlink`.",
    linkSavedNew: ({ nick }) => `✅ Аккаунт привязан к **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Ник FACEIT обновлен на **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Профиль FACEIT подтвержден (\`${playerId}\`) • авто-уведомления: **${auto ? "ВКЛ" : "ВЫКЛ"}** (\`/auto on|off\`).`,
    linkNotVerified:
      "⚠️ Точный ник пока не найден в FACEIT API (проверьте регистр/написание).",
    linkDmOk: "📩 Приветственное сообщение отправлено в ЛС.",
    linkDmFail:
      "⚠️ **Внимание:** Не удалось отправить тестовое ЛС. Откройте профиль бота -> **Сообщение** и напишите ему что-нибудь, чтобы разрешить ЛС.",
    linkReplyFoot:
      "При старте нового матча анализ придет в ЛС (`/mecz` работает всегда, `/unlink` — отвязать аккаунт).",
    unlinkDone: ({ nick }) =>
      `✅ Аккаунт FACEIT (**${nick}**) отвязан. Автоматические уведомления остановлены.`,
    unlinkNone: "ℹ️ Ваш Discord еще не привязан ни к какому нику FACEIT.",
    autoOn: ({ nick }) =>
      `✅ Авто-уведомления в ЛС для **${nick}** **включены** (\`/unlink\` — отписаться).`,
    autoOff: ({ nick }) =>
      `🔕 Авто-уведомления в ЛС для **${nick}** **выключены** (\`/mecz\` и \`/unlink\` доступны).`,
    meczNoKey: "На сервере не настроен `FACEIT_API_KEY`.",
    meczPlayerNotFound: ({ nick }) =>
      `Игрок **${nick}** не найден в FACEIT API. Проверьте ник через \`/link\`.`,
    meczNoMatches: ({ nick }) => `Для игрока **${nick}** не найдено недавних матчей CS2.`,
    meczLiveHeader: ({ status }) => `🔴 Активный матч (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Последний матч (${status || "завершен"}):`,
    embedTitle: ({ team1, team2 }) => `Анализ карт: ${team1} vs ${team2}`,
    embedYourTeam: " (Ваша команда)",
    embedGame: "Игра",
    embedRegion: "Регион",
    embedSample: ({ ok, total }) => `Выборка: **${ok}/${total}** игроков (посл. 30 матчей)`,
    embedPerspective: "Перспектива преимущества",
    embedTopPicks: "🟢 ТОП ПИКИ",
    embedNeutral: "🟡 НЕЙТРАЛЬНЫЕ",
    embedBan: "🔴 БАНИТЬ",
    embedNoMaps: "_Нет карт в этой категории_",
    embedRoster: ({ team }) => `Состав: ${team}`,
    embedNoPlayers: "Нет игроков",
    embedFooterOptOut: "Введите /unlink чтобы отписаться • Cache TTL 15 мин",
  },
  uk: {
    guideTitle: "FACEIT Map Analyzer — Інструкція бота",
    guideDesc:
      "Бот автоматично аналізує статистику карт CS2 за останні 30 матчів усіх 10 гравців та підказує піки й бани.",
    guideField1Name: "1. Прив'язка акаунта (/link)",
    guideField1Val:
      "Введіть `/link faceit_nick:ВашНік` будь-де в Discord (User-Install) або в приватних повідомленнях із ботом.\n" +
      "Якщо у вас немає спільного сервера з ботом, напишіть йому будь-яке повідомлення в ПП, щоб відкрити чат.",
    guideField2Name: "2. Авто-сповіщення (/auto)",
    guideField2Val:
      "Після прив'язки бот сам виявляє нові матчі FACEIT і надсилає аналіз карт у ПП.\n" +
      "Керуйте сповіщеннями командою `/auto status:on` або `/auto status:off`.",
    guideField3Name: "3. Ручний аналіз (/mecz)",
    guideField3Val:
      "Введіть `/mecz` у будь-який момент, щоб перевірити ваш поточний або останній матч CS2.",
    guideField4Name: "4. Відписатися (/unlink)",
    guideField4Val:
      "Щоб зупинити сповіщення та видалити прив'язку акаунта, введіть `/unlink`.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Акаунт FACEIT ще не прив'язано. Спочатку введіть `/link faceit_nick:ВашНік`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Discord прив'язано до ніка FACEIT **${nick}**!\n` +
      `Авто-сповіщення (\`/auto\`): **${auto ? "ON" : "OFF"}**.\n` +
      "Коли зайдете в новий матч, аналіз карт прийде сюди в ПП. Відписатися можна через `/unlink`.",
    linkSavedNew: ({ nick }) => `✅ Акаунт прив'язано до **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Оновлено нік FACEIT на **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Профіль FACEIT підтверджено (\`${playerId}\`) • авто-сповіщення: **${auto ? "УВІМК" : "ВИМК"}**.`,
    linkNotVerified: "⚠️ Точний нік ще не знайдено в FACEIT API (перевірте написання).",
    linkDmOk: "📩 Надіслано вітальне повідомлення в ПП.",
    linkDmFail:
      "⚠️ **Увага:** Не вдалося надіслати тестове ПП. Напишіть боту будь-яке повідомлення в ПП, щоб відкрити діалог.",
    linkReplyFoot: "Після старту матчу аналіз прийде в ПП (`/mecz` працює завжди, `/unlink` — відписатися).",
    unlinkDone: ({ nick }) => `✅ Акаунт FACEIT (**${nick}**) відв'язано. Сповіщення зупинено.`,
    unlinkNone: "ℹ️ Ваш Discord наразі не прив'язаний до жодного ніка FACEIT.",
    autoOn: ({ nick }) => `✅ Авто-сповіщення в ПП для **${nick}** **увімкнено** (\`/unlink\` — відписатися).`,
    autoOff: ({ nick }) => `🔕 Авто-сповіщення в ПП для **${nick}** **вимкнено**.`,
    meczNoKey: "На сервері не налаштовано `FACEIT_API_KEY`.",
    meczPlayerNotFound: ({ nick }) => `Гравця **${nick}** не знайдено в FACEIT API.`,
    meczNoMatches: ({ nick }) => `Для гравця **${nick}** не знайдено останніх матчів CS2.`,
    meczLiveHeader: ({ status }) => `🔴 Активний матч (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Останній матч (${status || "завершено"}):`,
    embedTitle: ({ team1, team2 }) => `Аналіз карт: ${team1} vs ${team2}`,
    embedYourTeam: " (Ваша команда)",
    embedGame: "Гра",
    embedRegion: "Регіон",
    embedSample: ({ ok, total }) => `Вибірка: **${ok}/${total}** гравців (ост. 30 матчів)`,
    embedPerspective: "Перспектива переваги",
    embedTopPicks: "🟢 ТОП ПІКИ",
    embedNeutral: "🟡 НЕЙТРАЛЬНІ",
    embedBan: "🔴 БАНИТИ",
    embedNoMaps: "_Немає карт у цій категорії_",
    embedRoster: ({ team }) => `Склад: ${team}`,
    embedNoPlayers: "Немає гравців",
    embedFooterOptOut: "Введіть /unlink щоб відписатися • Cache TTL 15 хв",
  },
  es: {
    guideTitle: "FACEIT Map Analyzer — Guía del bot",
    guideDesc:
      "El bot analiza automáticamente las estadísticas de mapas de CS2 de los últimos 30 partidos de los 10 jugadores.",
    guideField1Name: "1. Vincular cuenta (/link)",
    guideField1Val:
      "Usa `/link faceit_nick:TuNick` en cualquier lugar de Discord (User-Install) o por MD con el bot.\n" +
      "Si no compartes servidor con el bot, envíale primero cualquier mensaje privado para abrir el chat.",
    guideField2Name: "2. Alertas automáticas (/auto)",
    guideField2Val:
      "Al detectar un nuevo partido de FACEIT, recibirás el análisis por MD.\n" +
      "Actívalo o desactívalo con `/auto status:on` o `/auto status:off`.",
    guideField3Name: "3. Análisis manual (/mecz)",
    guideField3Val: "Usa `/mecz` en cualquier momento para analizar tu partido actual o más reciente.",
    guideField4Name: "4. Desvincular cuenta (/unlink)",
    guideField4Val: "Usa `/unlink` en cualquier momento para dejar de recibir alertas y eliminar tu vínculo.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Aún no has vinculado tu cuenta de FACEIT. Usa primero `/link faceit_nick:TuNick`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 ¡Cuenta vinculada con **${nick}**!\nAlertas automáticas (\`/auto\`): **${auto ? "ON" : "OFF"}**.\nUsa \`/unlink\` cuando quieras darte de baja.`,
    linkSavedNew: ({ nick }) => `✅ ¡Cuenta vinculada con **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Nick de FACEIT actualizado a **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Perfil FACEIT verificado (\`${playerId}\`) • alertas: **${auto ? "ON" : "OFF"}**.`,
    linkNotVerified: "⚠️ No se encontró ese nick exacto en la API de FACEIT.",
    linkDmOk: "📩 Mensaje de bienvenida enviado por MD.",
    linkDmFail: "⚠️ **Aviso:** No se pudo enviar el MD. Escribe primero al bot por privado para habilitar los mensajes.",
    linkReplyFoot: "Recibirás el análisis por MD al empezar partido (`/mecz` siempre disponible, `/unlink` para salir).",
    unlinkDone: ({ nick }) => `✅ Cuenta FACEIT (**${nick}**) desvinculada. Alertas detenidas.`,
    unlinkNone: "ℹ️ Tu cuenta de Discord no está vinculada actualmente.",
    autoOn: ({ nick }) => `✅ Alertas automáticas por MD para **${nick}** **ACTIVADAS** (\`/unlink\` para salir).`,
    autoOff: ({ nick }) => `🔕 Alertas automáticas por MD para **${nick}** **DESACTIVADAS**.`,
    meczNoKey: "`FACEIT_API_KEY` no está configurada.",
    meczPlayerNotFound: ({ nick }) => `No se encontró a **${nick}** en la API de FACEIT.`,
    meczNoMatches: ({ nick }) => `No hay partidos recientes de CS2 para **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Partido activo (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Último partido (${status || "finalizado"}):`,
    embedTitle: ({ team1, team2 }) => `Análisis de Mapas: ${team1} vs ${team2}`,
    embedYourTeam: " (Tu equipo)",
    embedGame: "Juego",
    embedRegion: "Región",
    embedSample: ({ ok, total }) => `Muestra: **${ok}/${total}** jugadores (últ. 30 partidos)`,
    embedPerspective: "Perspectiva de ventaja",
    embedTopPicks: "🟢 TOP PICKS",
    embedNeutral: "🟡 NEUTRALES",
    embedBan: "🔴 BANEAR",
    embedNoMaps: "_Sin mapas en esta categoría_",
    embedRoster: ({ team }) => `Equipo: ${team}`,
    embedNoPlayers: "Sin jugadores",
    embedFooterOptOut: "Usa /unlink para darte de baja • Cache TTL 15 min",
  },
  fr: {
    guideTitle: "FACEIT Map Analyzer — Guide du bot",
    guideDesc:
      "Le bot analyse automatiquement les stats de cartes CS2 des 30 derniers matchs des 10 joueurs.",
    guideField1Name: "1. Lier votre compte (/link)",
    guideField1Val:
      "Utilisez `/link faceit_nick:VotrePseudo` partout sur Discord (User-Install) ou en MP avec le bot.\n" +
      "Sans serveur en commun, envoyez d'abord un MP au bot pour ouvrir la discussion.",
    guideField2Name: "2. Alertes automatiques (/auto)",
    guideField2Val:
      "À chaque nouveau match FACEIT, le bot vous envoie l'analyse en MP.\n" +
      "Activez ou coupez les alertes avec `/auto status:on` ou `/auto status:off`.",
    guideField3Name: "3. Analyse manuelle (/mecz)",
    guideField3Val: "Utilisez `/mecz` à tout moment pour analyser votre match CS2 en cours ou récent.",
    guideField4Name: "4. Se désinscrire (/unlink)",
    guideField4Val: "Utilisez `/unlink` à tout moment pour arrêter les alertes et supprimer votre lien.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Compte FACEIT non lié. Utilisez d'abord `/link faceit_nick:VotrePseudo`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Compte lié avec **${nick}** !\nAlertes auto (\`/auto\`) : **${auto ? "ON" : "OFF"}**.\nUtilisez \`/unlink\` pour vous désinscrire.`,
    linkSavedNew: ({ nick }) => `✅ Compte lié avec **${nick}** !`,
    linkSavedUpdate: ({ nick }) => `✅ Pseudo FACEIT mis à jour : **${nick}**`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Profil FACEIT vérifié (\`${playerId}\`) • alertes : **${auto ? "ON" : "OFF"}**.`,
    linkNotVerified: "⚠️ Pseudo introuvable dans l'API FACEIT pour le moment.",
    linkDmOk: "📩 Message de bienvenue envoyé en MP.",
    linkDmFail: "⚠️ **Note :** Impossible d'envoyer un MP. Envoyez d'abord un message privé au bot pour débloquer les MP.",
    linkReplyFoot: "Vous recevrez l'analyse en MP au début du match (`/mecz` à tout moment, `/unlink` pour quitter).",
    unlinkDone: ({ nick }) => `✅ Compte FACEIT (**${nick}**) dissocié. Alertes arrêtées.`,
    unlinkNone: "ℹ️ Votre compte Discord n'est lié à aucun pseudo FACEIT.",
    autoOn: ({ nick }) => `✅ Alertes MP automatiques pour **${nick}** **ACTIVÉES** (\`/unlink\` pour quitter).`,
    autoOff: ({ nick }) => `🔕 Alertes MP automatiques pour **${nick}** **DÉSACTIVÉES**.`,
    meczNoKey: "`FACEIT_API_KEY` non configurée.",
    meczPlayerNotFound: ({ nick }) => `Joueur **${nick}** introuvable dans l'API FACEIT.`,
    meczNoMatches: ({ nick }) => `Aucun match CS2 récent trouvé pour **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Match en cours (${status}) :`,
    meczLastHeader: ({ status }) => `🕒 Dernier match (${status || "terminé"}) :`,
    embedTitle: ({ team1, team2 }) => `Analyse des cartes : ${team1} vs ${team2}`,
    embedYourTeam: " (Votre équipe)",
    embedGame: "Jeu",
    embedRegion: "Région",
    embedSample: ({ ok, total }) => `Échantillon : **${ok}/${total}** joueurs (30 derniers matchs)`,
    embedPerspective: "Perspective d'avantage",
    embedTopPicks: "🟢 TOP PICKS",
    embedNeutral: "🟡 NEUTRES",
    embedBan: "🔴 À BANNIR",
    embedNoMaps: "_Aucune carte dans cette catégorie_",
    embedRoster: ({ team }) => `Équipe : ${team}`,
    embedNoPlayers: "Aucun joueur",
    embedFooterOptOut: "Utilisez /unlink pour vous désinscrire • Cache TTL 15 min",
  },
  it: {
    guideTitle: "FACEIT Map Analyzer — Guida del bot",
    guideDesc:
      "Il bot analizza automaticamente le statistiche delle mappe CS2 delle ultime 30 partite di tutti i 10 giocatori.",
    guideField1Name: "1. Collega l'account (/link)",
    guideField1Val:
      "Usa `/link faceit_nick:TuoNick` ovunque su Discord (User-Install) o in DM con il bot.\n" +
      "Se non condividete un server, invia prima un messaggio privato al bot per aprire la chat.",
    guideField2Name: "2. Avvisi automatici (/auto)",
    guideField2Val:
      "Quando inizi una nuova partita FACEIT, riceverai l'analisi direttamente in DM.\n" +
      "Attiva o disattiva con `/auto status:on` o `/auto status:off`.",
    guideField3Name: "3. Analisi manuale (/mecz)",
    guideField3Val: "Usa `/mecz` in qualsiasi momento per analizzare la partita CS2 attuale o più recente.",
    guideField4Name: "4. Scollega account (/unlink)",
    guideField4Val: "Usa `/unlink` in qualsiasi momento per interrompere gli avvisi e rimuovere il collegamento.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Account FACEIT non ancora collegato. Usa prima `/link faceit_nick:TuoNick`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Account collegato con **${nick}**!\nAvvisi automatici (\`/auto\`): **${auto ? "ON" : "OFF"}**.\nUsa \`/unlink\` per disiscriverti.`,
    linkSavedNew: ({ nick }) => `✅ Account collegato con **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Nick FACEIT aggiornato a **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 Profilo FACEIT verificato (\`${playerId}\`) • avvisi: **${auto ? "ON" : "OFF"}**.`,
    linkNotVerified: "⚠️ Nick non ancora trovato nell'API FACEIT.",
    linkDmOk: "📩 Messaggio di benvenuto inviato in DM.",
    linkDmFail: "⚠️ **Nota:** Impossibile inviare il DM. Invia prima un messaggio privato al bot per abilitare i DM.",
    linkReplyFoot: "Riceverai l'analisi in DM a inizio partita (`/mecz` sempre disponibile, `/unlink` per uscire).",
    unlinkDone: ({ nick }) => `✅ Account FACEIT (**${nick}**) scollegato. Avvisi interrotti.`,
    unlinkNone: "ℹ️ Il tuo account Discord non è collegato ad alcun nick FACEIT.",
    autoOn: ({ nick }) => `✅ Avvisi DM automatici per **${nick}** **ATTIVATI** (\`/unlink\` per uscire).`,
    autoOff: ({ nick }) => `🔕 Avvisi DM automatici per **${nick}** **DISATTIVATI**.`,
    meczNoKey: "`FACEIT_API_KEY` non configurata.",
    meczPlayerNotFound: ({ nick }) => `Giocatore **${nick}** non trovato nell'API FACEIT.`,
    meczNoMatches: ({ nick }) => `Nessuna partita CS2 recente trovata per **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Partita attiva (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Ultima partita (${status || "terminata"}):`,
    embedTitle: ({ team1, team2 }) => `Analisi Mappe: ${team1} vs ${team2}`,
    embedYourTeam: " (La tua squadra)",
    embedGame: "Gioco",
    embedRegion: "Regione",
    embedSample: ({ ok, total }) => `Campione: **${ok}/${total}** giocatori (ultime 30 partite)`,
    embedPerspective: "Prospettiva vantaggio",
    embedTopPicks: "🟢 TOP PICK",
    embedNeutral: "🟡 NEUTRALI",
    embedBan: "🔴 DA BANNARE",
    embedNoMaps: "_Nessuna mappa in questa categoria_",
    embedRoster: ({ team }) => `Squadra: ${team}`,
    embedNoPlayers: "Nessun giocatore",
    embedFooterOptOut: "Usa /unlink per disiscriverti • Cache TTL 15 min",
  },
  cs: {
    guideTitle: "FACEIT Map Analyzer — Návod k botovi",
    guideDesc:
      "Bot automaticky analyzuje statistiky CS2 map z posledních 30 zápasů všech 10 hráčů a doporučí picky a bany.",
    guideField1Name: "1. Propojení účtu (/link)",
    guideField1Val:
      "Použij `/link faceit_nick:TvujNick` kdekoli na Discordu (User-Install) nebo v soukromé zprávě s botem.\n" +
      "Pokud nemáte společný server, pošli botovi nejprve jakoukoli soukromou zprávu.",
    guideField2Name: "2. Automatická upozornění (/auto)",
    guideField2Val:
      "Po propojení bot sám rozpozná nový FACEIT zápas a pošle analýzu do DM.\n" +
      "Kdykoli přepneš pomocí `/auto status:on` nebo `/auto status:off`.",
    guideField3Name: "3. Ruční analýza (/mecz)",
    guideField3Val: "Příkazem `/mecz` kdykoli zkontroluješ svůj aktuální nebo poslední CS2 zápas.",
    guideField4Name: "4. Odhlášení (/unlink)",
    guideField4Val: "Chceš přestat dostávat zprávy a odpojit účet? Použij `/unlink`.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Účet FACEIT ještě není propojen. Použij nejprve `/link faceit_nick:TvujNick`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Discord účet propojen s **${nick}**!\nAutomatická upozornění (\`/auto\`): **${auto ? "ON" : "OFF"}**.\nOdhlásit se můžeš kdykoli přes \`/unlink\`.`,
    linkSavedNew: ({ nick }) => `✅ Účet propojen s **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ FACEIT nick aktualizován na **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 FACEIT profil ověřen (\`${playerId}\`) • upozornění: **${auto ? "ZAP" : "VYP"}**.`,
    linkNotVerified: "⚠️ Tento nick zatím nebyl ve FACEIT API nalezen.",
    linkDmOk: "📩 Uvítací zpráva odeslána do DM.",
    linkDmFail: "⚠️ **Poznámka:** Nepodařilo se poslat DM. Napiš botovi nejprve zprávu v DM pro povolení zpráv.",
    linkReplyFoot: "Při novém zápase přijde analýza do DM (`/mecz` funguje vždy, `/unlink` odpojí účet).",
    unlinkDone: ({ nick }) => `✅ Účet FACEIT (**${nick}**) odpojen. Upozornění zastavena.`,
    unlinkNone: "ℹ️ Tvůj Discord účet není aktuálně propojen s žádným nickem.",
    autoOn: ({ nick }) => `✅ Automatická DM upozornění pro **${nick}** jsou **ZAPNUTÁ** (\`/unlink\` pro odhlášení).`,
    autoOff: ({ nick }) => `🔕 Automatická DM upozornění pro **${nick}** jsou **VYPNUTÁ**.`,
    meczNoKey: "Klíč `FACEIT_API_KEY` není nastaven.",
    meczPlayerNotFound: ({ nick }) => `Hráč **${nick}** nebyl ve FACEIT API nalezen.`,
    meczNoMatches: ({ nick }) => `Pro hráče **${nick}** nebyly nalezeny žádné nedávné CS2 zápasy.`,
    meczLiveHeader: ({ status }) => `🔴 Aktivní zápas (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Poslední zápas (${status || "dokončeno"}):`,
    embedTitle: ({ team1, team2 }) => `Analýza map: ${team1} vs ${team2}`,
    embedYourTeam: " (Tvůj tým)",
    embedGame: "Hra",
    embedRegion: "Region",
    embedSample: ({ ok, total }) => `Vzorek: **${ok}/${total}** hráčů (posl. 30 zápasů)`,
    embedPerspective: "Perspektiva výhody",
    embedTopPicks: "🟢 TOP PICKY",
    embedNeutral: "🟡 NEUTRÁLNÍ",
    embedBan: "🔴 ZABANOVAT",
    embedNoMaps: "_Žádné mapy v této kategorii_",
    embedRoster: ({ team }) => `Sestava: ${team}`,
    embedNoPlayers: "Žádní hráči",
    embedFooterOptOut: "Použij /unlink pro odhlášení • Cache TTL 15 min",
  },
  sv: {
    guideTitle: "FACEIT Map Analyzer — Botguide",
    guideDesc:
      "Boten analyserar automatiskt CS2-kartstatistik från de senaste 30 matcherna för alla 10 spelare.",
    guideField1Name: "1. Koppla konto (/link)",
    guideField1Val:
      "Kör `/link faceit_nick:DittNick` var som helst på Discord (User-Install) eller i DM med boten.\n" +
      "Om ni inte delar server, skicka ett valfritt DM till boten först.",
    guideField2Name: "2. Automatiska notiser (/auto)",
    guideField2Val:
      "När en ny FACEIT-match startar skickas kartanalysen till dina DM.\n" +
      "Växla när som helst med `/auto status:on` eller `/auto status:off`.",
    guideField3Name: "3. Manuell analys (/mecz)",
    guideField3Val: "Kör `/mecz` när som helst för att analysera din pågående eller senaste match.",
    guideField4Name: "4. Koppla bort (/unlink)",
    guideField4Val: "Kör `/unlink` när som helst för att avsluta notiser och ta bort din koppling.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Inget FACEIT-konto kopplat än. Kör `/link faceit_nick:DittNick` först.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Discord kopplat till **${nick}**!\nAuto-notiser (\`/auto\`): **${auto ? "ON" : "OFF"}**.\nAnvänd \`/unlink\` för att avregistrera dig.`,
    linkSavedNew: ({ nick }) => `✅ Konto kopplat till **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Uppdaterade FACEIT-nick till **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 FACEIT-profil verifierad (\`${playerId}\`) • auto-notiser: **${auto ? "PÅ" : "AV"}**.`,
    linkNotVerified: "⚠️ Hittade inte exakt det nicket i FACEIT API än.",
    linkDmOk: "📩 Välkomst-DM skickat.",
    linkDmFail: "⚠️ **Obs:** Kunde inte skicka test-DM. Skicka ett privat meddelande till boten först.",
    linkReplyFoot: "Analysen kommer i DM vid ny match (`/mecz` alltid tillgängligt, `/unlink` avslutar).",
    unlinkDone: ({ nick }) => `✅ FACEIT-kontot (**${nick}**) bortkopplat. Notiser stoppade.`,
    unlinkNone: "ℹ️ Ditt Discord-konto är inte kopplat till något FACEIT-nick.",
    autoOn: ({ nick }) => `✅ Auto-DM för **${nick}** är nu **PÅ** (\`/unlink\` för att avsluta).`,
    autoOff: ({ nick }) => `🔕 Auto-DM för **${nick}** är nu **AV**.`,
    meczNoKey: "`FACEIT_API_KEY` saknas på servern.",
    meczPlayerNotFound: ({ nick }) => `Spelaren **${nick}** hittades inte i FACEIT API.`,
    meczNoMatches: ({ nick }) => `Inga senaste CS2-matcher hittades för **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Aktiv match (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Senaste match (${status || "avslutad"}):`,
    embedTitle: ({ team1, team2 }) => `Kartanalys: ${team1} vs ${team2}`,
    embedYourTeam: " (Ditt lag)",
    embedGame: "Spel",
    embedRegion: "Region",
    embedSample: ({ ok, total }) => `Urval: **${ok}/${total}** spelare (senaste 30 matcher)`,
    embedPerspective: "Fördelsperspektiv",
    embedTopPicks: "🟢 TOPPVAL",
    embedNeutral: "🟡 NEUTRALA",
    embedBan: "🔴 BANNA",
    embedNoMaps: "_Inga kartor i denna kategori_",
    embedRoster: ({ team }) => `Lag: ${team}`,
    embedNoPlayers: "Inga spelare",
    embedFooterOptOut: "Använd /unlink för att avsluta • Cache TTL 15 min",
  },
  no: {
    guideTitle: "FACEIT Map Analyzer — Bot-veiledning",
    guideDesc:
      "Boten analyserer automatisk CS2-kartstatistikk fra de siste 30 kampene til alle 10 spillere.",
    guideField1Name: "1. Koble til konto (/link)",
    guideField1Val:
      "Kjør `/link faceit_nick:DittNick` hvor som helst på Discord (User-Install) eller i DM med boten.\n" +
      "Hvis dere ikke deler server, send en valgfri DM til boten først.",
    guideField2Name: "2. Automatiske varsler (/auto)",
    guideField2Val:
      "Når en ny FACEIT-kamp starter, sender boten kartanalysen rett til din DM.\n" +
      "Slå av/på når som helst med `/auto status:on` eller `/auto status:off`.",
    guideField3Name: "3. Manuell analyse (/mecz)",
    guideField3Val: "Kjør `/mecz` når som helst for å analysere din aktive eller siste CS2-kamp.",
    guideField4Name: "4. Fjern kobling (/unlink)",
    guideField4Val: "Kjør `/unlink` når som helst for å stoppe varsler og fjerne koblingen.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Ingen FACEIT-konto koblet til ennå. Kjør `/link faceit_nick:DittNick` først.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Discord koblet til **${nick}**!\nAutovarsler (\`/auto\`): **${auto ? "ON" : "OFF"}**.\nBruk \`/unlink\` for å melde deg av.`,
    linkSavedNew: ({ nick }) => `✅ Konto koblet til **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ Oppdaterte FACEIT-nick til **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 FACEIT-profil bekreftet (\`${playerId}\`) • autovarsler: **${auto ? "PÅ" : "AV"}**.`,
    linkNotVerified: "⚠️ Fant ikke akkurat dette nicket i FACEIT API ennå.",
    linkDmOk: "📩 Velkomst-DM sendt.",
    linkDmFail: "⚠️ **Merk:** Kunne ikke sende test-DM. Send en privat melding til boten først.",
    linkReplyFoot: "Analysen sendes på DM ved ny kamp (`/mecz` alltid tilgjengelig, `/unlink` melder av).",
    unlinkDone: ({ nick }) => `✅ FACEIT-konto (**${nick}**) frakoblet. Varsler stoppet.`,
    unlinkNone: "ℹ️ Discord-kontoen din er ikke koblet til noe FACEIT-nick.",
    autoOn: ({ nick }) => `✅ Auto-DM for **${nick}** er nå **PÅ** (\`/unlink\` for å melde av).`,
    autoOff: ({ nick }) => `🔕 Auto-DM for **${nick}** er nå **AV**.`,
    meczNoKey: "`FACEIT_API_KEY` er ikke konfigurert.",
    meczPlayerNotFound: ({ nick }) => `Spiller **${nick}** ble ikke funnet i FACEIT API.`,
    meczNoMatches: ({ nick }) => `Ingen nylige CS2-kamper funnet for **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Aktiv kamp (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Siste kamp (${status || "ferdig"}):`,
    embedTitle: ({ team1, team2 }) => `Kartanalyse: ${team1} vs ${team2}`,
    embedYourTeam: " (Ditt lag)",
    embedGame: "Spill",
    embedRegion: "Region",
    embedSample: ({ ok, total }) => `Utvalg: **${ok}/${total}** spillere (siste 30 kamper)`,
    embedPerspective: "Fordelsperspektiv",
    embedTopPicks: "🟢 TOPPVALG",
    embedNeutral: "🟡 NØYTRALE",
    embedBan: "🔴 BAN",
    embedNoMaps: "_Ingen kart i denne kategorien_",
    embedRoster: ({ team }) => `Lag: ${team}`,
    embedNoPlayers: "Ingen spillere",
    embedFooterOptOut: "Bruk /unlink for å melde av • Cache TTL 15 min",
  },
  nl: {
    guideTitle: "FACEIT Map Analyzer — Botgids",
    guideDesc:
      "De bot analyseert automatisch CS2-mapstatistieken van de laatste 30 wedstrijden van alle 10 spelers.",
    guideField1Name: "1. Account koppelen (/link)",
    guideField1Val:
      "Gebruik `/link faceit_nick:JouwNick` overal op Discord (User-Install) of in een DM met de bot.\n" +
      "Als jullie geen server delen, stuur de bot eerst een willekeurig privébericht.",
    guideField2Name: "2. Automatische meldingen (/auto)",
    guideField2Val:
      "Zodra een nieuwe FACEIT-wedstrijd start, stuurt de bot de mapanalyse naar je DM.\n" +
      "Schakel dit op elk moment in of uit met `/auto status:on` of `/auto status:off`.",
    guideField3Name: "3. Handmatige check (/mecz)",
    guideField3Val: "Gebruik `/mecz` om op elk moment je huidige of laatste CS2-wedstrijd te analyseren.",
    guideField4Name: "4. Ontkoppelen (/unlink)",
    guideField4Val: "Gebruik `/unlink` om meldingen te stoppen en je koppeling te verwijderen.",
    guideFooter: "FACEIT Map Analyzer • /link • /mecz • /auto • /unlink • /help",
    notLinked: "Je FACEIT-account is nog niet gekoppeld. Gebruik eerst `/link faceit_nick:JouwNick`.",
    linkWelcomeDm: ({ nick, auto }) =>
      `👋 Discord gekoppeld aan **${nick}**!\nAuto-meldingen (\`/auto\`): **${auto ? "AAN" : "UIT"}**.\nGebruik \`/unlink\` om je af te melden.`,
    linkSavedNew: ({ nick }) => `✅ Account gekoppeld aan **${nick}**!`,
    linkSavedUpdate: ({ nick }) => `✅ FACEIT-nick bijgewerkt naar **${nick}**:`,
    linkVerified: ({ playerId, auto }) =>
      `🎮 FACEIT-profiel geverifieerd (\`${playerId}\`) • meldingen: **${auto ? "AAN" : "UIT"}**.`,
    linkNotVerified: "⚠️ Deze nick is nog niet gevonden in de FACEIT API.",
    linkDmOk: "📩 Welkomst-DM verzonden.",
    linkDmFail: "⚠️ **Let op:** Kon geen test-DM sturen. Stuur de bot eerst een privébericht.",
    linkReplyFoot: "Bij een nieuwe wedstrijd komt de analyse in je DM (`/mecz` altijd beschikbaar, `/unlink` meldt af).",
    unlinkDone: ({ nick }) => `✅ FACEIT-account (**${nick}**) ontkoppeld. Meldingen gestopt.`,
    unlinkNone: "ℹ️ Je Discord-account is momenteel niet gekoppeld.",
    autoOn: ({ nick }) => `✅ Auto-DM voor **${nick}** staat nu **AAN** (\`/unlink\` om af te melden).`,
    autoOff: ({ nick }) => `🔕 Auto-DM voor **${nick}** staat nu **UIT**.`,
    meczNoKey: "`FACEIT_API_KEY` is niet geconfigureerd.",
    meczPlayerNotFound: ({ nick }) => `Speler **${nick}** niet gevonden in de FACEIT API.`,
    meczNoMatches: ({ nick }) => `Geen recente CS2-wedstrijden gevonden voor **${nick}**.`,
    meczLiveHeader: ({ status }) => `🔴 Actieve wedstrijd (${status}):`,
    meczLastHeader: ({ status }) => `🕒 Laatste wedstrijd (${status || "afgelopen"}):`,
    embedTitle: ({ team1, team2 }) => `Mapanalyse: ${team1} vs ${team2}`,
    embedYourTeam: " (Jouw team)",
    embedGame: "Spel",
    embedRegion: "Regio",
    embedSample: ({ ok, total }) => `Steekproef: **${ok}/${total}** spelers (laatste 30 wedstrijden)`,
    embedPerspective: "Voordeelperspectief",
    embedTopPicks: "🟢 TOP PICKS",
    embedNeutral: "🟡 NEUTRAAL",
    embedBan: "🔴 BANNEN",
    embedNoMaps: "_Geen maps in deze categorie_",
    embedRoster: ({ team }) => `Team: ${team}`,
    embedNoPlayers: "Geen spelers",
    embedFooterOptOut: "Gebruik /unlink om af te melden • Cache TTL 15 min",
  },
};

export function t(langCode, key, vars = {}) {
  const normalized = normalizeLangCode(langCode) || "en";
  const dict = TRANSLATIONS[normalized] || TRANSLATIONS.en;
  const entry = dict[key] ?? TRANSLATIONS.en[key];
  if (typeof entry === "function") {
    return entry(vars);
  }
  return entry ?? key;
}
