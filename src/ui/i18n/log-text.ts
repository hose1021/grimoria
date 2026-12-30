import type { LogEntry } from "../../core/model/types.ts";
import { isExternalRecord, isNumber, isString } from "../../core/model/external.ts";
import { t } from "./strings.ts";

export interface LocalizedLogLine {
  phase: string;
  title: string;
  detail: string;
}

interface LogGame {
  players?: Record<string, { name?: string; roleId?: string | null }>;
  winner?: { team?: string; reason?: string } | null;
}

function phaseText(entry: LogEntry): string {
  if (entry.phaseCode === "night" || entry.phaseCode === "day") {
    const number = isNumber(entry.phaseNumber) ? entry.phaseNumber : 0;

    return t(entry.phaseCode) + (number ? " " + number : "");
  }

  const phase = entry.phase || "";

  if (phase === "Подготовка") return t("logPhaseSetup");

  if (phase === "Итог") return t("logPhaseOver");
  const night = /^Ночь (\d+)$/.exec(phase);

  if (night) return t("night") + " " + night[1];
  const day = /^День (\d+)$/.exec(phase);

  if (day) return t("day") + " " + day[1];

  return phase;
}

function playerName(game: LogGame, id: string | null | undefined): string | null {
  if (!id) return null;
  const name = game.players?.[id]?.name;

  return isString(name) && name ? name : null;
}

function noteDetail(entry: LogEntry): string {
  if (!isString(entry.noteKey)) return entry.detail || "";

  const vars = isExternalRecord(entry.noteVars) ? entry.noteVars : undefined;

  const text = t(entry.noteKey, vars);

  return text === entry.noteKey ? entry.detail || "" : text;
}

function causeText(cause: string): string {
  const key = "logCause." + cause;
  const text = t(key);

  return text === key ? cause : text;
}

/**
 * Localizes one engine log entry for the console. The engine keeps its stored
 * Russian log contract; this maps the stable fields and line shapes the UI
 * shows onto catalog keys, falling back to the stored text for unknown lines.
 */
export function localizeLogText(
  entry: LogEntry,
  game: LogGame,
  roleName: (roleId: string | null | undefined) => string,
): LocalizedLogLine {
  const phase = phaseText(entry);
  const rawTitle = entry.title || "";
  const rawDetail = entry.detail || "";

  if (entry.kind === "ability" && rawTitle === "Рыбак: совет") {
    return {
      phase,
      title: t("fishermanLogTitle"),
      detail: rawDetail === "Совет передан устно." ? t("fishermanOralRecorded") : rawDetail,
    };
  }

  if (entry.case) {
    const key = "hostChoice." + entry.case;
    const title = t(key);

    if (title !== key) {
      let detail = rawDetail;

      if (detail) {
        const role = roleName(detail);

        if (role !== detail) detail = role;
      }

      return { phase, title, detail };
    }
  }

  if (isString(entry.roleId)) {
    return {
      phase,
      title: roleName(entry.roleId),
      detail: noteDetail(entry),
    };
  }

  switch (entry.kind) {
    case "setup":
      if (rawTitle === "Роли разданы") {
        return { phase, title: t("logSetupTitle"), detail: t("logSetupDetail") };
      }

      break;
    case "phase": {
      const night = /^Ночь (\d+)$/.exec(rawTitle);

      if (night) {
        const detail = rawDetail.includes("Город засыпает")
          ? t("logNightFall")
          : rawDetail.includes("Разбудите роли")
            ? t("logNightWake")
            : rawDetail;

        return { phase, title: t("night") + " " + night[1], detail };
      }

      const morning = /^Утро (\d+)$/.exec(rawTitle);

      if (morning) {
        const deaths = /^Погибли: (.+)\.$/.exec(rawDetail);

        const detail =
          rawDetail === "Ночью никто не погиб."
            ? t("logNoNightDeaths")
            : deaths
              ? t("logNightDeaths", { names: deaths[1] })
              : rawDetail;

        return {
          phase,
          title: t("logMorningTitle", { number: morning[1] }),
          detail,
        };
      }

      if (rawTitle === "Номинации открыты") {
        return {
          phase,
          title: t("logNominationsOpen"),
          detail: t("logNominationsOpenDetail"),
        };
      }

      break;
    }

    case "night": {
      if (rawTitle === "Знакомство Приспешников") {
        return {
          phase,
          title: t("logMinionInfo"),
          detail: rawDetail === "Информация показана." ? t("logInfoShown") : rawDetail,
        };
      }

      if (rawTitle === "Знакомство Демона") {
        return {
          phase,
          title: t("logDemonInfo"),
          detail: rawDetail === "Информация показана." ? t("logInfoShown") : rawDetail,
        };
      }

      if (rawTitle === "Имп атакует") {
        const died = /^Погиб: (.+)\.$/.exec(rawDetail);

        return {
          phase,
          title: t("logAttackTitle", { role: roleName("imp") }),
          detail: died ? t("logAttackVictim", { name: died[1] }) : rawDetail,
        };
      }

      break;
    }

    case "nomination": {
      const match = /^(.+) номинирует (.+)$/.exec(rawTitle);

      if (match) {
        const threshold = /^Порог: (\d+)\.$/.exec(rawDetail);

        return {
          phase,
          title: t("logNominationTitle", { nominator: match[1], nominee: match[2] }),
          detail: threshold ? t("logThreshold", { count: threshold[1] }) : rawDetail,
        };
      }

      break;
    }

    case "vote": {
      const match = /^Голосование: (\d+) из (\d+)$/.exec(rawTitle);

      if (match) {
        return {
          phase,
          title: t("logVoteResult", { count: match[1], threshold: match[2] }),
          detail: rawDetail,
        };
      }

      break;
    }

    case "death": {
      const match = /^(.+) погибает$/.exec(rawTitle);

      if (match) {
        const name = playerName(game, entry.playerId) ?? match[1]!;
        const detail = /^Причина: ([^.]+)\. Роль: (.+)\.$/.exec(rawDetail);

        if (detail) {
          const role = game.players?.[entry.playerId || ""]?.roleId;

          return {
            phase,
            title: t("logDeathTitle", { name }),
            detail: t("logDeathDetail", {
              cause: causeText(detail[1]!),
              role: role ? roleName(role) : detail[2],
            }),
          };
        }

        return { phase, title: t("logDeathTitle", { name }), detail: rawDetail };
      }

      break;
    }

    case "execution": {
      const match = /^Казнь: (.+)$/.exec(rawTitle);

      if (match) {
        const name = playerName(game, entry.playerId) ?? match[1]!;

        const detail =
          rawDetail === "Казнён и умер."
            ? t("ui.executedDied")
            : /мёртв|смерть не наступила/.test(rawDetail)
              ? t("ui.executedNoDeath")
              : rawDetail;

        return { phase, title: t("logExecutionTitle", { name }), detail };
      }

      break;
    }

    case "winner": {
      const winner = game.winner;

      if (winner?.team === "good" || winner?.team === "evil") {
        const reasonKey = winner.reason ? "winReason." + winner.reason : "";
        const reason = reasonKey ? t(reasonKey) : "";

        return {
          phase,
          title: t(winner.team === "good" ? "winnerGood" : "winnerEvil"),
          detail: reason && reason !== reasonKey ? reason : rawDetail,
        };
      }

      if (rawTitle === "Победа добра") {
        return { phase, title: t("winnerGood"), detail: rawDetail };
      }

      if (rawTitle === "Победа зла") {
        return { phase, title: t("winnerEvil"), detail: rawDetail };
      }

      break;
    }
  }

  return { phase, title: rawTitle, detail: rawDetail };
}
