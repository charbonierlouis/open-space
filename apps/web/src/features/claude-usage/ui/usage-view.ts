import {
  CLAUDE_USAGE_PROTOCOL_VERSION,
  type UsageLevel,
  type UsageWindowKind,
} from "@open-space/shared/domain";
import { settleUsage, windowsOf, worstWindow, type UsageState } from "../domain/claude-usage";
import type { UsageAlert } from "../domain/usage-alert";
import type { UsagePause } from "../domain/usage-pause";

// Modèles de vue de l'utilisation de Claude (fonctions pures) : libellés de la jauge, du panneau
// « Ma journée », de l'alerte et de la pause. Vocabulaire : « utilisation », « limite », jamais « tokens ».

export interface UsageInput {
  /** L'ordinateur est relié. */
  readonly linked: boolean;
  /** Version du protocole négociée avec l'assistant ; `null` hors connexion. */
  readonly negotiatedVersion: number | null;
  readonly usage: UsageState;
  readonly now: number;
}

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"] as const;
const DAY_MS = 24 * 60 * 60_000;

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0);
const hourMinute = (time: number): string => {
  const date = new Date(time);
  return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
};

/** « à 14 h 30 », « demain à 9 h 05 », « vendredi à 9 h 00 » (heure locale, sans le mot « Remise à zéro »). */
export function resetLabel(resetsAt: number, now: number): string {
  const days = Math.round((startOfDay(resetsAt) - startOfDay(now)) / DAY_MS);
  const time = `à ${hourMinute(resetsAt)}`;
  if (days <= 0) return time;
  if (days === 1) return `demain ${time}`;
  return `${DAYS[new Date(resetsAt).getDay()]} ${time}`;
}

const LEVEL_TEXT: Readonly<Record<UsageLevel, string>> = {
  normal: "Normale",
  near_limit: "Proche de la limite",
  limit_reached: "Limite atteinte",
};

const WINDOW_TITLES: Readonly<Record<UsageWindowKind, string>> = {
  session: "Session en cours",
  week: "Cette semaine",
};

export type GaugeTone = "neutral" | "normal" | "warning" | "danger";

const TONES: Readonly<Record<UsageLevel, GaugeTone>> = {
  normal: "normal",
  near_limit: "warning",
  limit_reached: "danger",
};

export interface GaugeView {
  /** Texte visible à côté de « Utilisation Claude » ; `null` : rien à chiffrer (jauge neutre). */
  readonly valueText: string | null;
  /** Remplissage de la barre (0 à 100) ; `null` : pas de barre. */
  readonly percent: number | null;
  /** Niveau de la fenêtre la plus chargée ; `null` : rien de mesuré. */
  readonly level: UsageLevel | null;
  readonly tone: GaugeTone;
  readonly accessibleLabel: string;
}

const gaugeLabel = (state: string) => `Utilisation Claude : ${state}. Ouvrir Ma journée`;

/** Les assistants antérieurs à la v14 ne diffusent pas l'utilisation. */
const supportsUsage = (version: number | null): boolean =>
  version !== null && version >= CLAUDE_USAGE_PROTOCOL_VERSION;

/** Jauge « Utilisation Claude » de la barre du haut : la fenêtre la plus chargée. */
export function gaugeView(input: UsageInput): GaugeView {
  const neutral = (state: string): GaugeView => ({
    valueText: null,
    percent: null,
    level: null,
    tone: "neutral",
    accessibleLabel: gaugeLabel(state),
  });
  if (!input.linked) return neutral("ordinateur non relié");
  if (!supportsUsage(input.negotiatedVersion)) return neutral("non disponible avec cet assistant");
  const { usage } = input;
  if (usage.kind === "unavailable") return neutral("non suivie avec ce type de compte");
  const worst = worstWindow(settleUsage(usage, input.now));
  if (!worst) return neutral("en attente");
  const { percent, level } = worst.window;
  const valueText = percent === null ? LEVEL_TEXT[level] : `${percent} %`;
  const suffix = level === "normal" ? "" : `, ${LEVEL_TEXT[level].toLowerCase()}`;
  return {
    valueText,
    percent,
    level,
    tone: TONES[level],
    accessibleLabel: gaugeLabel(
      percent === null ? valueText.toLowerCase() : `${valueText}${suffix}`,
    ),
  };
}

export interface UsageRow {
  readonly id: UsageWindowKind;
  readonly title: string;
  readonly valueText: string;
  readonly barPercent: number | null;
  readonly level: UsageLevel;
  readonly resetText: string | null;
}

export interface PanelUsageView {
  /** Pourquoi il n'y a pas de chiffres (ou rien à ajouter) ; `null` quand des fenêtres s'affichent. */
  readonly notice: string | null;
  readonly rows: readonly UsageRow[];
}

const WAITING_NOTICE = "L'utilisation apparaîtra dès que vos agents auront travaillé.";

/** Section « Utilisation de Claude » du panneau « Ma journée » : session et semaine. */
export function panelUsageView(input: UsageInput): PanelUsageView {
  const none = (notice: string): PanelUsageView => ({ notice, rows: [] });
  if (!input.linked) return none("Reliez votre ordinateur pour voir l'utilisation.");
  if (!supportsUsage(input.negotiatedVersion)) {
    return none("Mettez à jour l'assistant pour voir l'utilisation.");
  }
  if (input.usage.kind === "unavailable") {
    return none("Utilisation non suivie avec ce type de compte.");
  }
  const rows = windowsOf(settleUsage(input.usage, input.now)).map(
    ({ kind, window }): UsageRow => ({
      id: kind,
      title: WINDOW_TITLES[kind],
      valueText: window.percent === null ? LEVEL_TEXT[window.level] : `${window.percent} %`,
      barPercent: window.percent,
      level: window.level,
      resetText:
        window.resetsAt === null ? null : `Remise à zéro ${resetLabel(window.resetsAt, input.now)}`,
    }),
  );
  return rows.length === 0 ? none(WAITING_NOTICE) : { notice: null, rows };
}

export const USAGE_ALERT_ACTIONS = { detail: "Voir le détail", dismiss: "Compris" } as const;

const WINDOW_NAMES: Readonly<Record<UsageWindowKind, string>> = {
  session: "session",
  week: "semaine",
};

/** Alerte à 80 % : « Vous approchez de la limite d'utilisation de Claude (session : 85 %). » */
export function alertView(alert: UsageAlert): { message: string } {
  const parts = alert.windows.map((window) =>
    window.percent === null
      ? WINDOW_NAMES[window.kind]
      : `${WINDOW_NAMES[window.kind]} : ${window.percent} %`,
  );
  return {
    message: `Vous approchez de la limite d'utilisation de Claude (${parts.join(", ")}).`,
  };
}

/** Pause à 100 % : dit quand les agents reprennent seuls. */
export function pauseView(pause: UsagePause, now: number): { message: string } {
  return {
    message: `Limite d'utilisation atteinte : vos agents sont en pause et reprendront seuls ${resetLabel(pause.resumesAt, now)}.`,
  };
}

/** Statut d'un agent retenu par la pause (onglet « En direct »). */
export const PAUSED_AGENT_LABEL = "En pause : limite d'utilisation";
