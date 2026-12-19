import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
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
  LANGUAGE_OPTIONS,
  LANGUAGE_PROMPT_TEXT,
  normalizeLangCode,
  resolveUserLanguage,
  t,
} from "./i18n.js";
import {
  analyzeMatchForCandidates,
  ensureUserFaceitPlayerId,
} from "./matchService.js";
import { setSavedUserLanguage } from "./userLangs.js";
import {
  getUserLinkByDiscordId,
  normalizeFaceitNickInput,
  removeUserLinkByDiscordId,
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
  const lang = resolveUserLanguage(interaction.user.id, interaction.locale);
  const rawNick = interaction.options.getString("faceit_nick", true);
  const faceitNick = normalizeFaceitNickInput(rawNick);

  if (!faceitNick) {
    await interaction.reply({
      content: t(lang, "notLinked"),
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
  const { isNew, entry } = await upsertUserLink({
    discordUserId: interaction.user.id,
    discordUsername: interaction.user.username,
    faceitNick: canonicalNick,
    faceitPlayerId: resolvedPlayer?.player_id || null,
  });

  let dmDelivered = true;
  try {
    await interaction.user.send({
      content: t(lang, "linkWelcomeDm", {
        nick: canonicalNick,
        auto: entry.autoNotify,
      }),
    });
  } catch (error) {
    dmDelivered = false;
    console.warn(
      `[Discord][Link] Nie udało się wysłać powitalnego DM do ${interaction.user.id} (code=${error?.code ?? "-"}): ${error?.message}`
    );
  }

  const statusLine = isNew
    ? t(lang, "linkSavedNew", { nick: canonicalNick })
    : t(lang, "linkSavedUpdate", { nick: canonicalNick });

  const playerNote = resolvedPlayer?.player_id
    ? t(lang, "linkVerified", {
        playerId: resolvedPlayer.player_id,
        auto: entry.autoNotify,
      })
    : t(lang, "linkNotVerified");

  const dmNotice = dmDelivered ? t(lang, "linkDmOk") : t(lang, "linkDmFail");

  await interaction.editReply({
    content:
      `${statusLine}\n` +
      `${playerNote}\n\n` +
      `${t(lang, "linkReplyFoot")}\n\n` +
      `${dmNotice}`,
  });
}

function shouldReplyEphemeral(interaction) {
  return (
    interaction.inGuild() ||
    interaction.context === InteractionContextType.PrivateChannel
  );
}

async function handleUnlinkCommand(interaction) {
  const lang = resolveUserLanguage(interaction.user.id, interaction.locale);
  const ephemeral = shouldReplyEphemeral(interaction);
  const result = await removeUserLinkByDiscordId(interaction.user.id);

  const content = result.removed
    ? t(lang, "unlinkDone", { nick: result.faceitNick || "FACEIT" })
    : t(lang, "unlinkNone");

  await interaction.reply({
    content,
    ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
  });
}

async function handleMeczCommand(interaction) {
  const lang = resolveUserLanguage(interaction.user.id, interaction.locale);
  const ephemeral = shouldReplyEphemeral(interaction);
  const userLink = getUserLinkByDiscordId(interaction.user.id);

  if (!userLink) {
    await interaction.reply({
      content: t(lang, "notLinked"),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : undefined);

  if (!config.faceitApiKey) {
    await interaction.editReply({
      content: t(lang, "meczNoKey"),
    });
    return;
  }

  const playerId = await ensureUserFaceitPlayerId(userLink, config.faceitApiKey);
  if (!playerId) {
    await interaction.editReply({
      content: t(lang, "meczPlayerNotFound", { nick: userLink.faceitNick }),
    });
    return;
  }

  const history = await fetchPlayerMatchHistory(playerId, config.faceitApiKey, {
    game: "cs2",
    limit: 5,
  });

  if (history.length === 0) {
    await interaction.editReply({
      content: t(lang, "meczNoMatches", { nick: userLink.faceitNick }),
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
    lang,
  });

  const isLive = isMatchActiveStatus(result.matchDetails.status);
  console.log(
    `[Discord][Mecz] user=${interaction.user.id} nick=${userLink.faceitNick} ` +
    `matchId=${selectedItem.match_id} historyStatus=${selectedItem.status || "-"} ` +
    `matchStatus=${result.matchDetails.status || "-"} isLive=${isLive}`
  );
  const headerText = isLive
    ? t(lang, "meczLiveHeader", { status: result.matchDetails.status })
    : t(lang, "meczLastHeader", { status: result.matchDetails.status });

  await interaction.editReply({
    content: headerText,
    embeds: [embed],
  });
}

async function handleAutoCommand(interaction) {
  const lang = resolveUserLanguage(interaction.user.id, interaction.locale);
  const ephemeral = shouldReplyEphemeral(interaction);
  const statusChoice = interaction.options.getString("status", true);
  const enabled = statusChoice === "on";

  const updated = await setUserAutoNotify(interaction.user.id, enabled);
  if (!updated) {
    await interaction.reply({
      content: t(lang, "notLinked"),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: enabled
      ? t(lang, "autoOn", { nick: updated.faceitNick })
      : t(lang, "autoOff", { nick: updated.faceitNick }),
    ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
  });
}

export function buildLanguagePromptPayload() {
  const rows = [];
  for (let i = 0; i < LANGUAGE_OPTIONS.length; i += 4) {
    const slice = LANGUAGE_OPTIONS.slice(i, i + 4);
    const row = new ActionRowBuilder().addComponents(
      slice.map((opt) =>
        new ButtonBuilder()
          .setCustomId(`lang:${opt.code}`)
          .setEmoji(opt.emoji)
          .setStyle(ButtonStyle.Secondary)
      )
    );
    rows.push(row);
  }

  return {
    content: LANGUAGE_PROMPT_TEXT,
    components: rows,
  };
}

export function buildOnboardingEmbed(langCode = "en") {
  const lang = normalizeLangCode(langCode) || "en";

  return new EmbedBuilder()
    .setColor(0xff5500)
    .setTitle(t(lang, "guideTitle"))
    .setDescription(t(lang, "guideDesc"))
    .addFields(
      {
        name: t(lang, "guideField1Name"),
        value: t(lang, "guideField1Val"),
        inline: false,
      },
      {
        name: t(lang, "guideField2Name"),
        value: t(lang, "guideField2Val"),
        inline: false,
      },
      {
        name: t(lang, "guideField3Name"),
        value: t(lang, "guideField3Val"),
        inline: false,
      },
      {
        name: t(lang, "guideField4Name"),
        value: t(lang, "guideField4Val"),
        inline: false,
      }
    )
    .setFooter({ text: t(lang, "guideFooter") })
    .setTimestamp();
}

async function handleHelpCommand(interaction) {
  const prompt = buildLanguagePromptPayload();
  const shouldBeEphemeral = shouldReplyEphemeral(interaction);

  await interaction.reply(
    shouldBeEphemeral
      ? { ...prompt, flags: MessageFlags.Ephemeral }
      : prompt
  );
}

client.on(Events.MessageCreate, async (message) => {
  if (message.author?.bot || message.guild) {
    return;
  }

  try {
    await message.channel.send(buildLanguagePromptPayload());
  } catch (error) {
    console.warn("[Discord] Nie udało się wysłać wyboru języka DM:", error.message);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isButton()) {
    if (!interaction.customId.startsWith("lang:")) {
      return;
    }

    const langCode = normalizeLangCode(interaction.customId.slice(5));
    if (!langCode) {
      return;
    }

    try {
      await setSavedUserLanguage(interaction.user.id, langCode);
      const embed = buildOnboardingEmbed(langCode);
      const shouldBeEphemeral = shouldReplyEphemeral(interaction);

      await interaction.reply(
        shouldBeEphemeral
          ? { embeds: [embed], flags: MessageFlags.Ephemeral }
          : { embeds: [embed] }
      );
    } catch (error) {
      console.error("[Discord] Błąd podczas wyboru języka:", error);
    }
    return;
  }

  if (!interaction.isChatInputCommand()) {
    return;
  }

  const handlers = {
    config: handleConfigCommand,
    link: handleLinkCommand,
    unlink: handleUnlinkCommand,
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

function formatCategoryMaps(maps, team1Label, team2Label, lang = "en") {
  if (!maps || maps.length === 0) {
    return t(lang, "embedNoMaps");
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

function formatRosterCompact(players, lang = "en") {
  if (!players || players.length === 0) {
    return t(lang, "embedNoPlayers");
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
  lang = "en",
}) {
  const { matchId, matchUrl, game, region, competitionName, faction1, faction2 } = matchDetails;
  const team1Label = truncate(faction1.name, 18);
  const team2Label = truncate(faction2.name, 18);
  const team1RoleSuffix = isUserTeamFirst ? t(lang, "embedYourTeam") : "";

  const metaParts = [
    `Match ID: \`${matchId}\``,
    game ? `${t(lang, "embedGame")}: **${String(game).toUpperCase()}**` : null,
    region ? `${t(lang, "embedRegion")}: **${region}**` : null,
    statsMeta
      ? t(lang, "embedSample", { ok: statsMeta.succeeded, total: statsMeta.total })
      : null,
  ].filter(Boolean);

  const description =
    `${metaParts.join(" • ")}\n` +
    `${t(lang, "embedPerspective")}: **${faction1.name}**${team1RoleSuffix} vs **${faction2.name}**`;

  const embed = new EmbedBuilder()
    .setColor(0xff5500)
    .setTitle(t(lang, "embedTitle", { team1: faction1.name, team2: faction2.name }))
    .setDescription(description)
    .addFields(
      {
        name: t(lang, "embedTopPicks"),
        value: formatCategoryMaps(analysis.topPicks, team1Label, team2Label, lang),
        inline: false,
      },
      {
        name: t(lang, "embedNeutral"),
        value: formatCategoryMaps(analysis.neutral, team1Label, team2Label, lang),
        inline: false,
      },
      {
        name: t(lang, "embedBan"),
        value: formatCategoryMaps(analysis.bans, team1Label, team2Label, lang),
        inline: false,
      },
      {
        name: `${t(lang, "embedRoster", { team: team1Label })}${team1RoleSuffix}`,
        value: formatRosterCompact(faction1.players, lang),
        inline: true,
      },
      {
        name: t(lang, "embedRoster", { team: team2Label }),
        value: formatRosterCompact(faction2.players, lang),
        inline: true,
      }
    )
    .setFooter({
      text: competitionName
        ? `${competitionName} • ${t(lang, "embedFooterOptOut")}`
        : t(lang, "embedFooterOptOut"),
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
  lang = null,
}) {
  if (!isDiscordReady()) {
    const error = new Error("Bot Discord nie jest jeszcze połączony lub brakuje DISCORD_TOKEN.");
    error.statusCode = 503;
    throw error;
  }

  const effectiveLang =
    normalizeLangCode(lang) ||
    (targetUserId ? resolveUserLanguage(targetUserId) : "en");

  const { matchId } = matchDetails;
  const embed = buildMatchEmbed({
    isUserTeamFirst,
    matchDetails,
    analysis,
    statsMeta,
    lang: effectiveLang,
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
