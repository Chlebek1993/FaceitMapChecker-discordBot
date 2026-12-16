import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
} from "discord.js";
import { registerSlashCommands } from "./commands.js";
import {
  getDefaultSavedChannel,
  getSavedChannelForGuild,
  setSavedChannelForGuild,
} from "./guildConfig.js";

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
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

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "config") {
    return;
  }

  try {
    if (!interaction.inGuild() || !interaction.guildId) {
      await interaction.reply({
        content: "Komenda `/config` może być używana tylko na serwerze Discord.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const hasManageGuild = interaction.memberPermissions?.has(
      PermissionFlagsBits.ManageGuild
    );
    if (!hasManageGuild) {
      await interaction.reply({
        content: "Brak uprawnień. Wymagane uprawnienie **Zarządzanie serwerem** (Manage Server) lub **Administrator**.",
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
  } catch (error) {
    console.error("[Discord] Błąd podczas obsługi /config:", error);
    const errorPayload = {
      content: "Wystąpił błąd podczas zapisywania konfiguracji kanału.",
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
 * Sends a CS2 map veto analysis embed (TOP PICKI / NEUTRALNE / DO ZBANOWANIA) to Discord.
 */
export async function sendMatchEmbed({
  channelId,
  guildId = null,
  matchDetails,
  analysis,
  statsMeta,
}) {
  if (!isDiscordReady()) {
    const error = new Error("Bot Discord nie jest jeszcze połączony lub brakuje DISCORD_TOKEN.");
    error.statusCode = 503;
    throw error;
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

  const { matchId, matchUrl, game, region, competitionName, faction1, faction2 } = matchDetails;
  const team1Label = truncate(faction1.name, 18);
  const team2Label = truncate(faction2.name, 18);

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
    `Perspektywa przewagi: **${faction1.name}** vs **${faction2.name}**`;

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
        name: `Skład: ${team1Label}`,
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

  const message = await channel.send({ embeds: [embed] });
  return message.id;
}
