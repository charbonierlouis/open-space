import {
  CEO_ROUTINE_DAY_OF_MONTH_MAX,
  CEO_ROUTINE_DAY_OF_MONTH_MIN,
  CEO_ROUTINE_HOUR_MAX,
  CEO_ROUTINE_HOUR_MIN,
  CEO_ROUTINE_MINUTE_MAX,
  CEO_ROUTINE_MINUTE_MIN,
  CEO_ROUTINE_WEEKDAY_MAX,
  CEO_ROUTINE_WEEKDAY_MIN,
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_ROUTINE_WEEKDAYS,
  MIN_CEO_ROUTINE_WEEKDAYS,
  type CeoRoutineProposal,
  type CeoRoutineSchedule,
  type CeoRoutineTime,
} from "@open-space/shared/domain";
import type { CeoChatContext } from "./ceo-chat-request";
import { boundedText } from "./ceo-proposal";

export type CeoRoutineProposalValidation =
  | { ok: true; proposal: CeoRoutineProposal }
  /** `message` : texte du bridge (rendu au modèle), qui ne reprend jamais la valeur fournie. */
  | { ok: false; message: string };

const refuse = (message: string): CeoRoutineProposalValidation => ({ ok: false, message });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isIntegerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function parseTime(raw: unknown): CeoRoutineTime | null {
  if (!isRecord(raw)) return null;
  const { hour, minute } = raw;
  if (!isIntegerIn(hour, CEO_ROUTINE_HOUR_MIN, CEO_ROUTINE_HOUR_MAX)) return null;
  if (!isIntegerIn(minute, CEO_ROUTINE_MINUTE_MIN, CEO_ROUTINE_MINUTE_MAX)) return null;
  return { hour, minute };
}

/** Planning relu champ par champ (rien de superflu n'est conservé) ; `null` si hors bornes. */
function parseSchedule(raw: unknown): CeoRoutineSchedule | null {
  if (!isRecord(raw)) return null;
  const time = parseTime(raw.time);
  if (time === null) return null;
  switch (raw.kind) {
    case "daily":
      return { kind: "daily", time };
    case "weekly": {
      const { days } = raw;
      if (!Array.isArray(days) || days.length > MAX_CEO_ROUTINE_WEEKDAYS) return null;
      if (
        !days.every((day) => isIntegerIn(day, CEO_ROUTINE_WEEKDAY_MIN, CEO_ROUTINE_WEEKDAY_MAX))
      ) {
        return null;
      }
      const unique = [...new Set(days as number[])].sort((a, b) => a - b);
      return unique.length < MIN_CEO_ROUTINE_WEEKDAYS
        ? null
        : { kind: "weekly", days: unique, time };
    }
    case "monthly":
      return isIntegerIn(raw.dayOfMonth, CEO_ROUTINE_DAY_OF_MONTH_MIN, CEO_ROUTINE_DAY_OF_MONTH_MAX)
        ? { kind: "monthly", dayOfMonth: raw.dayOfMonth, time }
        : null;
    default:
      return null;
  }
}

/**
 * Valide la proposition de routine (non fiable) rendue par le modèle : mêmes règles que la
 * proposition de tâche pour les textes, l'agent (∈ équipe du contexte) et son bureau, et un
 * planning dans les bornes de `@open-space/shared`. Le fuseau est TOUJOURS celui du contexte : une
 * valeur fournie par le modèle est ignorée. Les champs superflus sont retirés.
 */
export function validateCeoRoutineProposal(
  raw: unknown,
  context: CeoChatContext,
): CeoRoutineProposalValidation {
  if (!isRecord(raw)) return refuse("la proposition n'est pas un objet");
  const title = boundedText(raw.title, MAX_CEO_PROPOSAL_TITLE_LENGTH, {
    keepNewlines: false,
    required: true,
  });
  if (title === null) return refuse("titre absent ou hors bornes");
  const reason = boundedText(raw.reason, MAX_CEO_REASON_LENGTH, {
    keepNewlines: true,
    required: true,
  });
  if (reason === null) return refuse("raison absente ou hors bornes");
  let description: string | null = "";
  if (raw.description !== undefined) {
    description = boundedText(raw.description, MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH, {
      keepNewlines: true,
      required: false,
    });
    if (description === null) return refuse("description invalide ou hors bornes");
  }
  const member = context.team.find((candidate) => candidate.agentId === raw.agentId);
  if (!member) return refuse("l'agent choisi ne fait pas partie de l'équipe");
  if (raw.officeId !== member.officeId) {
    return refuse("le bureau doit être celui de l'agent choisi");
  }
  if (!context.offices.some((office) => office.officeId === member.officeId)) {
    return refuse("le bureau de l'agent n'existe pas");
  }
  const schedule = parseSchedule(raw.schedule);
  if (schedule === null) {
    return refuse(
      "planning invalide : daily, weekly (jours 0 à 6, au moins un) ou monthly (jour 1 à 31), avec une heure 0-23 et une minute 0-59 entières",
    );
  }
  return {
    ok: true,
    proposal: {
      kind: "routine",
      title,
      ...(description === "" ? {} : { description }),
      officeId: member.officeId,
      agentId: member.agentId,
      schedule,
      timeZone: context.timeZone,
      reason,
    },
  };
}
