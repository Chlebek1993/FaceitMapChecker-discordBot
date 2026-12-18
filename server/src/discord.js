import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  Partials,
  PermissionFlagsBits,
} from "discord.js";
import { registerSlashCommands } from "./commands.js";
import { config } from "./config.js";
import {
  fetchPlayerByNickname,
  fetchPlayerMatchHistory,
  isMatchActiveStatus,
  isMatchPotentiallyActiveHistoryItem,
} from "./faceit.js";
import {
  getDefaultSavedChannel,
  getSavedChannelForGuild,
  setSavedChannelForGuild,
} from "./guildConfig.js";
import {
  analyzeMatchForCandidates,
  ensureUserFaceitPlayerId,
} from "./matchService.js";
import {
  getUserLinkByDiscordId,
  normalizeFaceitNickInput,
  setUserAutoNotify,
  upsertUserLink,
} from "./userLinks.js";

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel],
});

let ready = false;
let loginPromise = null;

client.once(Events.ClientReady, async (readyClient) => {
  ready = true;
  console.log(`[Discord] Zalogowano jako ${readyClient.user.tag}`);

  try {
    await registerSlashCommands(readyClient);
  } catch (error) {
    console.warn("[Discord] Nie udało się zarejestrować slash komend:", error.message);
  }
});

async function handleConfigCommand(interaction) {
  if (!interaction.inGuild() || !interaction.guildId || !interaction.guild) {
    await interaction.reply({
      content: "Komenda `/config` działa wyłącznie na serwerze Discord, do którego bot został dodany.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const hasManageGuild = interaction.memberPermissions?.has(
    PermissionFlagsBits.ManageGuild
  );
  if (!hasManageGuild) {
    await interaction.reply({
      content:
        "Brak uprawnień. Wymagane uprawnienie **Zarządzanie serwerem** (Manage Server) lub **Administrator**.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const selectedChannel = interaction.options.getChannel("channel", true);
  if (!selectedChannel || !selectedChannel.isTextBased()) {
    await interaction.reply({
      content: "Wybierz poprawny kanał tekstowy.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await setSavedChannelForGuild({
    guildId: interaction.guildId,
    channelId: selectedChannel.id,
    channelName: selectedChannel.name || null,
    updatedBy: interaction.user.id,
  });

  let permissionWarning = "";
  if (client.user && typeof selectedChannel.permissionsFor === "function") {
    const botPerms = selectedChannel.permissionsFor(client.user);
    const canSend = botPerms?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
    ]);
    if (canSend === false) {
      permissionWarning =
        "\n⚠️ Uwaga: bot nie ma obecnie uprawnień do wyświetlania lub pisania na tym kanale.";
    }
  }

  await interaction.reply({
    content: `✅ Zapisano kanał analiz meczów FACEIT dla tego serwera: <#${selectedChannel.id}>.${permissionWarning}`,
    flags: MessageFlags.Ephemeral,
  });
}

async function handleLinkCommand(interaction) {
  const rawNick = interaction.options.getString("faceit_nick", true);
  const faceitNick = normalizeFaceitNickInput(rawNick);

  if (!faceitNick) {
    await interaction.reply({
      content: "Podaj poprawny nick FACEIT.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let resolvedPlayer = null;
  if (config.faceitApiKey) {
    try {
      resolvedPlayer = await fetchPlayerByNickname(faceitNick, config.faceitApiKey);
    } catch (error) {
      console.warn(
        `[Discord][Link] Nie udało się pobrać player_id dla "${faceitNick}": ${error.message}`
      );
    }
  }

  const canonicalNick = resolvedPlayer?.nickname || faceitNick;
  const { token, isNew, entry } = await upsertUserLink({
    discordUserId: interaction.user.id,
    discordUsername: interaction.user.username,
    faceitNick: canonicalNick,
    faceitPlayerId: resolvedPlayer?.player_id || null,
  });

  let dmDelivered = true;
  try {
    await interaction.user.send({
      content:
        `👋 Powiązano konto Discord z nickiem FACEIT **${canonicalNick}**!\n` +
        `Automatyczne powiadomienia o meczach (`/auto`): **${entry.autoNotify ? "ON" : "OFF"}**.\n` +
        `Możesz korzystać z bota bez wtyczki (watcher w tle + komenda \`/mecz\`), albo opcjonalnie wkleić token do wtyczki: \`${token}\``,
    });
  } catch (error) {
    dmDelivered = false;
    console.warn(
      `[Discord][Link] Nie udało się wysłać powitalnego DM do ${interaction.user.id} (code=${error?.code ?? "-"}): ${error?.message}`
    );
  }

  const statusLine = isNew
    ? `✅ Powiązano konto z nickiem **${canonicalNick}**!`
    : `✅ Zaktualizowano powiązanie dla nicku **${canonicalNick}** (zachowano token):`;

  const playerNote = resolvedPlayer?.player_id
    ? `🎮 Zweryfikowano profil FACEIT (\`${resolvedPlayer.player_id}\`) • auto-powiadomienia: **${entry.autoNotify ? "włączone" : "wyłączone"}** (\`/auto on|off\`).`
    : "⚠️ Nie znaleziono jeszcze dokładnie takiego nicku w FACEIT API (sprawdź wielkość liter/pisownię lub spróbuj ponownie później).";

  const dmNotice = dmDelivered
    ? "📩 Wysłano wiadomość powitalną na Twoje DM."
    : "⚠️ **Uwaga:** Bot nie mógł wysłać do Ciebie wiadomości testowej na DM (brak wspólnego serwera z włączonymi DM lub brak wcześniejszej rozmowy z botem).\n" +
      "👉 Kliknij profil bota -> **Wiadomość** i wyślij do niego dowolną wiadomość (albo użyj `/link` bezpośrednio w DM z botem), aby odblokować otrzymywanie analiz.";

  await interaction.editReply({
    content:
      `${statusLine}\n` +
      `${playerNote}\n\n` +
      `**Bez wtyczki:** po wejściu do nowego meczu otrzymasz analizę map na DM (w dowolnej chwili działa też \`/mecz\`).\n` +
      `**Z wtyczką (opcjonalnie):** token parowania \`${token}\`\n\n` +
      `${dmNotice}`,
  });
}

function shouldReplyEphemeral(interaction) {
  return (
    interaction.inGuild() ||
    interaction.context === InteractionContextType.PrivateChannel
  );
}

async function handleMeczCommand(interaction) {
  const ephemeral = shouldReplyEphemeral(interaction);
  const userLink = getUserLinkByDiscordId(interaction.user.id);

  if (!userLink) {
    await interaction.reply({
      content: "Nie masz jeszcze powiązanego konta FACEIT. Najpierw użyj `/link faceit_nick:TwojNick`.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : undefined);

  if (!config.faceitApiKey) {
    await interaction.editReply({
      content: "Serwer nie ma skonfigurowanego klucza `FACEIT_API_KEY`.",
    });
    return;
  }

  const playerId = await ensureUserFaceitPlayerId(userLink, config.faceitApiKey);
  if (!playerId) {
    await interaction.editReply({
      content:
        `Nie znaleziono gracza **${userLink.faceitNick}** w FACEIT API. ` +
        "Sprawdź pisownię i zaktualizuj nick przez `/link faceit_nick:TwojNick`.",
    });
    return;
  }

  const history = await fetchPlayerMatchHistory(playerId, config.faceitApiKey, {
    game: "cs2",
    limit: 5,
  });

  if (history.length === 0) {
    await interaction.editReply({
      content: `Brak ostatnich meczów CS2 dla gracza **${userLink.faceitNick}**.`,
    });
    return;
  }

  const activeItem = history.find((item) => isMatchPotentiallyActiveHistoryItem(item));
  const selectedItem = activeItem || history[0];
  const result = await analyzeMatchForCandidates(
    selectedItem.match_id,
    [userLink.faceitNick, playerId],
    config.faceitApiKey
  );

  const embed = buildMatchEmbed({
    matchDetails: result.matchDetails,
    analysis: result.analysis,
    statsMeta: result.statsMeta,
    isUserTeamFirst: result.isUserTeamFirst,
  });

  const isLive = isMatchActiveStatus(result.matchDetails.status);
  const headerText = isLive
    ? `🔴 Aktywny mecz (${result.matchDetails.status}):`
    : `🕒 Ostatni mecz (${result.matchDetails.status || "zakończony"}):`;

  await interaction.editReply({
    content: headerText,
    embeds: [embed],
  });
}

async function handleAutoCommand(interaction) {
  const ephemeral = shouldReplyEphemeral(interaction);
  const statusChoice = interaction.options.getString("status", true);
  const enabled = statusChoice === "on";

  const updated = await setUserAutoNotify(interaction.user.id, enabled);
  if (!updated) {
    await interaction.reply({
      content: "Nie masz jeszcze powiązanego konta FACEIT. Najpierw użyj `/link faceit_nick:TwojNick`.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: enabled
      ? `✅ Automatyczne powiadomienia DM o nowych meczach dla **${updated.faceitNick}** zostały **włączone**.`
      : `🔕 Automatyczne powiadomienia DM dla **${updated.faceitNick}** zostały **wyłączone** (nadal możesz używać \`/mecz\`).`,
    ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
  });
}

const DEFAULT_EXTENSION_DOWNLOAD_URL =
  "https://github.com/Chlebek1993/FaceitMapChecker-discordBot/releases/latest";

export function buildOnboardingEmbed(
  downloadUrl = (process.env.EXTENSION_DOWNLOAD_URL || config.extensionDownloadUrl || "").trim()
) {
  const effectiveUrl = (downloadUrl || "").trim() || DEFAULT_EXTENSION_DOWNLOAD_URL;

  return new EmbedBuilder()
    .setColor(0xff5500)
    .setTitle("FACEIT Map Analyzer — Instrukcja startowa")
    .setDescription(
      "Korzystaj z analiz map CS2 **bez instalowania wtyczki** lub rozbuduj przeglądarkę o opcjonalną automatyzację lobby."
    )
    .addFields(
      {
        name: "1. Bez wtyczki (dla każdego)",
        value:
          "1. Wpisz `/link faceit_nick:TwojNick` (działa jako User-Install wszędzie albo tutaj w DM z botem).\n" +
          "2. Gdy wejdziesz do nowego meczu na FACEIT, bot sam wykryje lobby i wyśle analizę map na Twoje DM.\n" +
          "3. W dowolnej chwili możesz też użyć `/mecz` (ręczna analiza aktywnego/ostatniego meczu) lub `/auto on|off`.\n" +
          "4. Jeśli bot nie może wysłać Ci DM bez wspólnego serwera, napisz do niego dowolną wiadomość prywatną.",
        inline: false,
      },
      {
        name: "2. Z wtyczką (opcjonalnie)",
        value:
          "Dla chętnych na natychmiastowe wykrycie lobby w przeglądarce oraz opcjonalne **Auto-accept** i **AutoMapBan** (AnalyzerBan / User Ban).\n" +
          `Pobierz najnowszą paczkę wtyczki tutaj:\n${effectiveUrl}`,
        inline: false,
      },
      {
        name: "3. Instalacja opcjonalnej wtyczki (Chrome / Opera / Edge / Brave)",
        value:
          "1. Jeśli miałeś już wcześniej zainstalowaną starszą wersję wtyczki, **najpierw usuń ją** w menedżerze rozszerzeń (`chrome://extensions` lub `opera://extensions`).\n" +
          "2. Pobrany plik `.zip` **należy rozpakować** do osobnego folderu (przeglądarka nie wczyta samego archiwum `.zip`).\n" +
          "3. Otwórz stronę rozszerzeń (`chrome://extensions`, `opera://extensions`, `edge://extensions` lub `brave://extensions`), włącz **Tryb dewelopera** i kliknij **Załaduj rozpakowane**, wskazując rozpakowany folder z `manifest.json`.",
        inline: false,
      },
      {
        name: "4. Parowanie wtyczki tokenem (/link)",
        value:
          "Po wpisaniu `/link faceit_nick:TwojNick` skopiuj wygenerowany 8-znakowy token, kliknij ikonę wtyczki w przeglądarce, wklej go w pole **Token Discord (/link)** i kliknij **Zapisz**.",
        inline: false,
      }
    )
    .setFooter({ text: "FACEIT Map Analyzer • /link • /mecz • /auto • /help" })
    .setTimestamp();
}

async function handleHelpCommand(interaction) {
  const embed = buildOnboardingEmbed();
  const shouldBeEphemeral = shouldReplyEphemeral(interaction);

  await interaction.reply(
    shouldBeEphemeral
      ? { embeds: [embed], flags: MessageFlags.Ephemeral }
      : { embeds: [embed] }
  );
}

client.on(Events.MessageCreate, async (message) => {
  if (message.author?.bot || message.guild) {
    return;
  }

  try {
    const embed = buildOnboardingEmbed();
    await message.channel.send({ embeds: [embed] });
  } catch (error) {
    console.warn("[Discord] Nie udało się wysłać instrukcji DM:", error.message);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) {
    return;
  }

  const handlers = {
    config: handleConfigCommand,
    link: handleLinkCommand,
    mecz: handleMeczCommand,
    auto: handleAutoCommand,
    help: handleHelpCommand,
  };

  const handler = handlers[interaction.commandName];
  if (!handler) {
    return;
  }

  try {
    await handler(interaction);
  } catch (error) {
    console.error(`[Discord] Błąd podczas obsługi /${interaction.commandName}:`, error);
    const errorPayload = {
      content: "Wystąpił błąd podczas wykonywania komendy.",
      flags: MessageFlags.Ephemeral,
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorPayload).catch(() => {});
    } else {
      await interaction.reply(errorPayload).catch(() => {});
    }
  }
});

export function isDiscordReady() {
  return ready && client.isReady();
}

export async function initDiscordBot(token) {
  if (!token) {
    console.warn("[Discord] Brak DISCORD_TOKEN w .env — bot nie został uruchomiony.");
    return;
  }

  if (loginPromise) {
    return loginPromise;
  }

  loginPromise = client.login(token).catch((error) => {
    ready = false;
    loginPromise = null;
    console.error("[Discord] Nie udało się zalogować bota:", error.message);
    throw error;
  });

  return loginPromise;
}

function truncate(text, maxLength) {
  if (!text || text.length <= maxLength) {
    return text || "";
  }
  return `${text.slice(0, maxLength - 1)}…`;
}

function formatTeamLineStat(teamLabel, stats) {
  const kdPart = stats.avgKd !== null ? `, K/D ${stats.avgKd.toFixed(2)}` : "";
  return `${teamLabel}: **${stats.winRate.toFixed(1)}%** (${stats.games}g${kdPart})`;
}

function formatCategoryMaps(maps, team1Label, team2Label) {
  if (!maps || maps.length === 0) {
    return "_Brak map w tej kategorii_";
  }

  const lines = [];
  let totalLength = 0;

  for (const entry of maps) {
    const sign = entry.advantageScore > 0 ? "+" : "";
    const block =
      `**${entry.map}** (Score: \`${sign}${entry.advantageScore.toFixed(1)}\`)\n` +
      `${formatTeamLineStat(team1Label, entry.team1)} • ${formatTeamLineStat(team2Label, entry.team2)}`;

    const addedLength = block.length + (lines.length > 0 ? 1 : 0);
    if (totalLength + addedLength > 1000) {
      lines.push("…");
      break;
    }

    lines.push(block);
    totalLength += addedLength;
  }

  return lines.join("\n");
}

function formatRosterCompact(players) {
  if (!players || players.length === 0) {
    return "Brak graczy";
  }
  return truncate(players.map((p) => p.nickname).join(", "), 1024);
}

/**
 * Resolves the target Discord channel ID:
 * 1. Saved /config channel for the guild (or configuration default).
 * 2. Fallback to config.discordChannelId from .env.
 */
export async function resolveTargetChannelId({ fallbackChannelId, guildId = null } = {}) {
  if (guildId) {
    const guildSaved = getSavedChannelForGuild(guildId);
    if (guildSaved) {
      return guildSaved;
    }
  }

  if (fallbackChannelId) {
    const envChannel =
      client.channels.cache.get(fallbackChannelId) ||
      (await client.channels.fetch(fallbackChannelId).catch(() => null));
    const envGuildId = envChannel?.guildId || null;
    if (envGuildId) {
      const guildSaved = getSavedChannelForGuild(envGuildId);
      if (guildSaved) {
        return guildSaved;
      }
    }
  }

  const defaultSaved = getDefaultSavedChannel();
  if (defaultSaved?.channelId) {
    return defaultSaved.channelId;
  }

  return fallbackChannelId || null;
}

export function buildMatchEmbed({
  isUserTeamFirst = false,
  matchDetails,
  analysis,
  statsMeta,
}) {
  const { matchId, matchUrl, game, region, competitionName, faction1, faction2 } = matchDetails;
  const team1Label = truncate(faction1.name, 18);
  const team2Label = truncate(faction2.name, 18);
  const team1RoleSuffix = isUserTeamFirst ? " (Twoja drużyna)" : "";

  const metaParts = [
    `Match ID: \`${matchId}\``,
    game ? `Gra: **${String(game).toUpperCase()}**` : null,
    region ? `Region: **${region}**` : null,
    statsMeta
      ? `Próba: **${statsMeta.succeeded}/${statsMeta.total}** graczy (ost. 30 meczów)`
      : null,
  ].filter(Boolean);

  const description =
    `${metaParts.join(" • ")}\n` +
    `Perspektywa przewagi: **${faction1.name}**${team1RoleSuffix} vs **${faction2.name}**`;

  const embed = new EmbedBuilder()
    .setColor(0xff5500)
    .setTitle(`Analiza Map: ${faction1.name} vs ${faction2.name}`)
    .setDescription(description)
    .addFields(
      {
        name: "🟢 TOP PICKI",
        value: formatCategoryMaps(analysis.topPicks, team1Label, team2Label),
        inline: false,
      },
      {
        name: "🟡 NEUTRALNE",
        value: formatCategoryMaps(analysis.neutral, team1Label, team2Label),
        inline: false,
      },
      {
        name: "🔴 DO ZBANOWANIA",
        value: formatCategoryMaps(analysis.bans, team1Label, team2Label),
        inline: false,
      },
      {
        name: `Skład: ${team1Label}${team1RoleSuffix}`,
        value: formatRosterCompact(faction1.players),
        inline: true,
      },
      {
        name: `Skład: ${team2Label}`,
        value: formatRosterCompact(faction2.players),
        inline: true,
      }
    )
    .setFooter({
      text: competitionName
        ? `FACEIT Map Analyzer • ${competitionName}`
        : "FACEIT Map Analyzer • Cache TTL 15 min",
    })
    .setTimestamp();

  if (matchUrl) {
    embed.setURL(matchUrl);
  }

  return embed;
}

/**
 * Sends a CS2 map veto analysis embed (TOP PICKI / NEUTRALNE / DO ZBANOWANIA)
 * directly via DM (when targetUserId is set) or to the configured Discord channel.
 */
export async function sendMatchEmbed({
  channelId,
  guildId = null,
  targetUserId = null,
  isUserTeamFirst = false,
  matchDetails,
  analysis,
  statsMeta,
}) {
  if (!isDiscordReady()) {
    const error = new Error("Bot Discord nie jest jeszcze połączony lub brakuje DISCORD_TOKEN.");
    error.statusCode = 503;
    throw error;
  }

  const { matchId } = matchDetails;
  const embed = buildMatchEmbed({
    isUserTeamFirst,
    matchDetails,
    analysis,
    statsMeta,
  });

  if (targetUserId) {
    try {
      const user = await client.users.fetch(targetUserId);
      const dmMessage = await user.send({ embeds: [embed] });
      console.log(
        `[Discord][DM] Wysłano analizę matchId=${matchId} do discordUserId=${targetUserId} messageId=${dmMessage.id}`
      );
      return dmMessage.id;
    } catch (error) {
      const code = error?.code ?? "-";
      const status = error?.status ?? "-";
      console.error(
        `[Discord][DM] Nie udało się wysłać DM do discordUserId=${targetUserId} (matchId=${matchId}) code=${code} status=${status}: ${error?.message}`
      );

      if (error?.code === 50007) {
        const dmError = new Error(
          "Nie udało się wysłać analizy na DM (50007 Cannot send messages to this user) — użytkownik ma zablokowane prywatne wiadomości od bota."
        );
        dmError.statusCode = 403;
        dmError.discordCode = 50007;
        throw dmError;
      }

      const dmError = new Error(
        `Błąd wysyłania DM do użytkownika ${targetUserId} (code=${code}): ${error?.message || "nieznany błąd"}`
      );
      dmError.statusCode = typeof error?.status === "number" ? error.status : 502;
      dmError.discordCode = error?.code;
      throw dmError;
    }
  }

  const targetChannelId = await resolveTargetChannelId({
    fallbackChannelId: channelId,
    guildId,
  });

  if (!targetChannelId) {
    const error = new Error(
      "Nie skonfigurowano kanału Discord (użyj /config lub ustaw DISCORD_CHANNEL_ID w .env)."
    );
    error.statusCode = 500;
    throw error;
  }

  const channel = await client.channels.fetch(targetChannelId);
  if (!channel || !channel.isTextBased()) {
    const error = new Error(
      `Kanał Discord (${targetChannelId}) nie istnieje lub nie jest kanałem tekstowym.`
    );
    error.statusCode = 500;
    throw error;
  }

  const message = await channel.send({ embeds: [embed] });
  return message.id;
}
