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
  getDefaultSavedChannel,
  getSavedChannelForGuild,
  setSavedChannelForGuild,
} from "./guildConfig.js";
import { normalizeFaceitNickInput, upsertUserLink } from "./userLinks.js";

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

  const { token, isNew } = await upsertUserLink({
    discordUserId: interaction.user.id,
    discordUsername: interaction.user.username,
    faceitNick,
  });

  let dmDelivered = true;
  try {
    await interaction.user.send({
      content:
        `👋 Powiązano konto Discord z nickiem FACEIT **${faceitNick}**!\n` +
        `Tutaj będziesz otrzymywać prywatne analizy map po wejściu do lobby.\n` +
        `Twój token parowania: \`${token}\``,
    });
  } catch (error) {
    dmDelivered = false;
    console.warn(
      `[Discord][Link] Nie udało się wysłać powitalnego DM do ${interaction.user.id} (code=${error?.code ?? "-"}): ${error?.message}`
    );
  }

  const statusLine = isNew
    ? `✅ Wygenerowano nowy token dla nicku **${faceitNick}**:`
    : `✅ Zaktualizowano powiązanie dla nicku **${faceitNick}** (zachowano Twój token):`;

  const dmNotice = dmDelivered
    ? "📩 Wysłano testową wiadomość powitalną na Twoje DM."
    : "⚠️ **Uwaga:** Bot nie mógł wysłać do Ciebie wiadomości testowej na DM (brak wspólnego serwera z włączonymi DM lub brak wcześniejszej rozmowy z botem).\n" +
      "👉 Kliknij profil bota -> **Wiadomość** i wyślij do niego dowolną wiadomość (albo użyj `/link` bezpośrednio w DM z botem), aby odblokować otrzymywanie analiz.";

  await interaction.editReply({
    content:
      `${statusLine}\n` +
      `Token: \`${token}\`\n\n` +
      `Wklej ten token w ustawieniach wtyczki przeglądarkowej, aby otrzymywać analizy map na prywatną wiadomość.\n` +
      `${dmNotice}`,
  });
}

const DEFAULT_EXTENSION_DOWNLOAD_URL =
  "https://github.com/Chlebek1993/FaceitMapChecker-discordBot/releases/latest";

export function buildOnboardingEmbed(
  downloadUrl = (process.env.EXTENSION_DOWNLOAD_URL || config.extensionDownloadUrl || "").trim()
) {
  const effectiveUrl = (downloadUrl || "").trim() || DEFAULT_EXTENSION_DOWNLOAD_URL;
  const downloadText = `Pobierz najnowszą paczkę wtyczki tutaj:\n${effectiveUrl}`;

  return new EmbedBuilder()
    .setColor(0xff5500)
    .setTitle("FACEIT Map Analyzer — Instrukcja startowa")
    .setDescription(
      "Skonfiguruj wtyczkę w 2 minuty, aby automatycznie dostawać analizy map na DM po wejściu do lobby FACEIT."
    )
    .addFields(
      {
        name: "1. Jak to działa",
        value:
          "Po wejściu do pokoju meczu na FACEIT wtyczka automatycznie wykrywa mecz, analizuje statystyki map (z ostatnich 30 meczów CS2 wszystkich 10 graczy) i wysyła gotowe rekomendacje pick/ban prosto na Twoje prywatne wiadomości (DM).",
        inline: false,
      },
      {
        name: "2. Pobranie wtyczki",
        value: downloadText,
        inline: false,
      },
      {
        name: "3. Instalacja w przeglądarce (Chrome / Opera / Edge / Brave)",
        value:
          "1. Jeśli miałeś już wcześniej zainstalowaną starszą wersję wtyczki, **najpierw usuń ją** w menedżerze rozszerzeń (`chrome://extensions` lub `opera://extensions`).\n" +
          "2. Pobrany plik `.zip` **należy rozpakować** do osobnego folderu (przeglądarka nie wczyta samego archiwum `.zip`).\n" +
          "3. Otwórz stronę rozszerzeń (`chrome://extensions`, `opera://extensions`, `edge://extensions` lub `brave://extensions`).\n" +
          "4. Włącz **Tryb dewelopera** (Developer mode).\n" +
          "5. Kliknij **Załaduj rozpakowane** (Load unpacked) i wskaż rozpakowany folder zawierający plik `manifest.json`.",
        inline: false,
      },
      {
        name: "4. Parowanie konta (/link)",
        value:
          "1. Wpisz komendę `/link faceit_nick:TwojNick` w dowolnym miejscu (aplikacja działa jako User-Install — nie trzeba dodawać bota na serwer) lub w DM z botem.\n" +
          "2. Jeśli bot nie może wysłać Ci DM bez wspólnego serwera, napisz do niego dowolną wiadomość prywatną.\n" +
          "3. Skopiuj wygenerowany 8-znakowy token, kliknij ikonę wtyczki, wklej go w pole **Token Discord (/link)** i kliknij **Zapisz**.",
        inline: false,
      }
    )
    .setFooter({ text: "FACEIT Map Analyzer • Wpisz /help w dowolnym momencie" })
    .setTimestamp();
}

async function handleHelpCommand(interaction) {
  const embed = buildOnboardingEmbed();
  const shouldBeEphemeral =
    interaction.inGuild() ||
    interaction.context === InteractionContextType.PrivateChannel;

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

  if (
    interaction.commandName !== "config" &&
    interaction.commandName !== "link" &&
    interaction.commandName !== "help"
  ) {
    return;
  }

  try {
    if (interaction.commandName === "config") {
      await handleConfigCommand(interaction);
    } else if (interaction.commandName === "link") {
      await handleLinkCommand(interaction);
    } else {
      await handleHelpCommand(interaction);
    }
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
