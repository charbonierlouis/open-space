"use client";

import { useMemo } from "react";
import { timeZoneOptions } from "./routine-format";
import { ChoiceGroup, CheckGroup, FIELD_CLASS, FieldError } from "./choice-group";
import {
  SCHEDULE_CHOICES,
  WEEKDAY_CHOICES,
  toggleDay,
  withScheduleKind,
  type RoutineFormErrors,
  type RoutineFormValues,
  type ScheduleChoice,
} from "./routine-form-view";

/** Les fuseaux horaires connus de la plateforme, pour la liste de suggestions du champ. */
function knownTimeZones(): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  return typeof supported === "function" ? supported("timeZone") : [];
}

/**
 * Le planning d'une routine : type (une fois, chaque jour, chaque semaine, chaque mois, avancé), date,
 * heure, jours, jour du mois ou expression, et fuseau horaire. Partagé par l'éditeur de routine et le
 * formulaire « Nouvelle tâche ». `kinds` limite les types proposés ; avec un seul type, le choix est masqué.
 * Les erreurs du domaine et du serveur sont reliées aux champs (`aria-invalid`, `aria-describedby`).
 */
export function RoutineScheduleFields({
  uid,
  values,
  errors,
  legend = "Quand ?",
  kinds = SCHEDULE_CHOICES.map((choice) => choice.value),
  now,
  disabled = false,
  onChange,
}: {
  uid: string;
  values: RoutineFormValues;
  errors: RoutineFormErrors;
  /** Titre du groupe de choix du planning. */
  legend?: string;
  kinds?: readonly ScheduleChoice[];
  now: number;
  disabled?: boolean;
  onChange: (next: RoutineFormValues) => void;
}) {
  const zones = useMemo(
    () => timeZoneOptions(knownTimeZones(), values.timeZone, now),
    [values.timeZone, now],
  );
  const set = (patch: Partial<RoutineFormValues>) => onChange({ ...values, ...patch });
  const scheduleError = errors.schedule;
  const scheduleProps = {
    "aria-invalid": scheduleError ? (true as const) : undefined,
    "aria-describedby": scheduleError ? `${uid}-schedule-error` : undefined,
  };
  const { scheduleKind } = values;
  const needsTime = scheduleKind !== "cron";

  return (
    <div className="flex flex-col gap-3">
      {kinds.length > 1 && (
        <ChoiceGroup
          legend={legend}
          name={`${uid}-schedule`}
          choices={SCHEDULE_CHOICES.filter((choice) => kinds.includes(choice.value))}
          value={scheduleKind}
          disabled={disabled}
          onChange={(kind) => onChange(withScheduleKind(values, kind, now))}
        />
      )}

      {scheduleKind === "once" && (
        <div>
          <label htmlFor={`${uid}-date`} className="mb-1 block text-sm font-bold">
            Date
          </label>
          <input
            id={`${uid}-date`}
            type="date"
            value={values.date}
            disabled={disabled}
            onChange={(event) => set({ date: event.target.value })}
            className={FIELD_CLASS}
            {...scheduleProps}
          />
        </div>
      )}

      {scheduleKind === "weekly" && (
        <CheckGroup
          legend="Jours"
          choices={WEEKDAY_CHOICES}
          selected={values.days}
          disabled={disabled}
          invalid={Boolean(scheduleError)}
          describedBy={scheduleError ? `${uid}-schedule-error` : undefined}
          onToggle={(day) => set({ days: toggleDay(values.days, day) })}
        />
      )}

      {scheduleKind === "monthly" && (
        <div>
          <label htmlFor={`${uid}-day-of-month`} className="mb-1 block text-sm font-bold">
            Jour du mois
          </label>
          <input
            id={`${uid}-day-of-month`}
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            value={values.dayOfMonth}
            disabled={disabled}
            onChange={(event) => set({ dayOfMonth: event.target.value })}
            className={`${FIELD_CLASS} sm:max-w-32`}
            {...scheduleProps}
          />
        </div>
      )}

      {needsTime && (
        <div>
          <label htmlFor={`${uid}-time`} className="mb-1 block text-sm font-bold">
            Heure
          </label>
          <input
            id={`${uid}-time`}
            type="time"
            value={values.time}
            disabled={disabled}
            onChange={(event) => set({ time: event.target.value })}
            className={`${FIELD_CLASS} sm:max-w-40`}
            {...scheduleProps}
          />
        </div>
      )}

      {scheduleKind === "cron" && (
        <div>
          <label htmlFor={`${uid}-cron`} className="mb-1 block text-sm font-bold">
            Expression cron (réglage avancé)
          </label>
          <input
            id={`${uid}-cron`}
            value={values.cron}
            disabled={disabled}
            spellCheck={false}
            autoCapitalize="off"
            placeholder="0 9 * * 1-5"
            onChange={(event) => set({ cron: event.target.value })}
            className={`${FIELD_CLASS} font-mono`}
            aria-invalid={scheduleError ? true : undefined}
            aria-describedby={`${uid}-cron-hint${scheduleError ? ` ${uid}-schedule-error` : ""}`}
          />
          <p id={`${uid}-cron-hint`} className="mt-1 text-xs text-[#4B4A55]">
            Cinq champs : minute, heure, jour du mois, mois, jour de la semaine. Une exécution
            toutes les 15 minutes au plus.
          </p>
        </div>
      )}

      <FieldError id={`${uid}-schedule-error`} message={scheduleError} />

      <div>
        <label htmlFor={`${uid}-zone`} className="mb-1 block text-sm font-bold">
          Fuseau horaire
        </label>
        <select
          id={`${uid}-zone`}
          value={values.timeZone}
          disabled={disabled}
          onChange={(event) => set({ timeZone: event.target.value })}
          className={FIELD_CLASS}
          aria-invalid={errors.timeZone ? true : undefined}
          aria-describedby={errors.timeZone ? `${uid}-zone-error` : undefined}
        >
          {zones.map((zone) => (
            <option key={zone.value} value={zone.value}>
              {zone.label}
            </option>
          ))}
        </select>
        <FieldError id={`${uid}-zone-error`} message={errors.timeZone} />
      </div>
    </div>
  );
}
