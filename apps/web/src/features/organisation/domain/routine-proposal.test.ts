import { describe, expect, it } from "vitest";
import {
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_REASON_LENGTH,
} from "@open-space/shared/domain";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createRoutineProposal, type RoutineProposalDraft } from "./routine-proposal";
import type { RoutineSchedule } from "./routine-schedule";
import { MAX_TASK_TITLE_LENGTH } from "./task";

const office = officeFixture({ id: "office-web" });
const camille = agentFixture({ id: "camille", officeId: "office-web" });
const draft = (override: Partial<RoutineProposalDraft> = {}): RoutineProposalDraft => ({
  title: "Rapport hebdomadaire",
  description: "Résumer les ventes.",
  officeId: "office-web",
  agentId: "camille",
  schedule: { kind: "weekly", days: [3, 1, 3], time: { hour: 9, minute: 0 } },
  timeZone: "Europe/Paris",
  reason: "Camille suit les ventes.",
  ...override,
});
const failure = (result: ReturnType<typeof createRoutineProposal>) =>
  result.ok ? null : result.error;

describe("createRoutineProposal : validation d'une proposition de routine du CEO", () => {
  it("accepte une routine valide et normalise le planning (jours triés, sans doublon)", () => {
    expect(createRoutineProposal(draft(), office, camille)).toEqual({
      ok: true,
      value: {
        title: "Rapport hebdomadaire",
        description: "Résumer les ventes.",
        officeId: "office-web",
        agentId: "camille",
        schedule: { kind: "weekly", days: [1, 3], time: { hour: 9, minute: 0 } },
        timeZone: "Europe/Paris",
        reason: "Camille suit les ventes.",
      },
    });
  });

  it("range une consigne blanche en `null` et rogne titre et raison", () => {
    const result = createRoutineProposal(
      draft({ title: "  Rapport ", description: "  ", reason: " Parce que. " }),
      office,
      camille,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { title: "Rapport", description: null, reason: "Parce que." },
    });
  });

  it("refuse un bureau ou un agent inconnu", () => {
    expect(failure(createRoutineProposal(draft(), null, camille))?.code).toBe("unknown_reference");
    expect(failure(createRoutineProposal(draft(), office, null))?.code).toBe("unknown_reference");
    expect(failure(createRoutineProposal(draft({ agentId: "autre" }), office, camille))?.code).toBe(
      "unknown_reference",
    );
  });

  it("refuse le CEO comme agent et un agent d'un autre bureau", () => {
    const ceo = agentFixture({ id: "camille", kind: "ceo", officeId: "office-web" });
    expect(failure(createRoutineProposal(draft(), office, ceo))?.code).toBe("invalid");
    const elsewhere = agentFixture({ id: "camille", officeId: "office-2" });
    expect(failure(createRoutineProposal(draft(), office, elsewhere))).toMatchObject({
      code: "agent_not_in_office",
    });
  });

  it("refuse un planning invalide, ou hors des trois sortes proposables", () => {
    const bad: RoutineSchedule[] = [
      { kind: "daily", time: { hour: 24, minute: 0 } },
      { kind: "weekly", days: [], time: { hour: 9, minute: 0 } },
      { kind: "weekly", days: [7], time: { hour: 9, minute: 0 } },
      { kind: "monthly", dayOfMonth: 32, time: { hour: 9, minute: 0 } },
      { kind: "once", at: 5_000_000_000_000 },
      { kind: "cron", expression: "0 9 * * 1" },
    ];
    for (const schedule of bad) {
      expect(failure(createRoutineProposal(draft({ schedule }), office, camille))).toMatchObject({
        code: "invalid",
        field: "schedule",
      });
    }
  });

  it("refuse un fuseau horaire inconnu", () => {
    expect(
      failure(createRoutineProposal(draft({ timeZone: "Mars/Olympus" }), office, camille)),
    ).toMatchObject({
      code: "invalid",
      field: "timeZone",
    });
  });

  it("borne le titre, la consigne et la raison", () => {
    const long = (n: number) => "x".repeat(n);
    for (const [override, field] of [
      [{ title: long(MAX_TASK_TITLE_LENGTH + 1) }, "title"],
      [{ title: "  " }, "title"],
      [{ description: long(MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH + 1) }, "description"],
      [{ reason: " " }, "reason"],
      [{ reason: long(MAX_CEO_REASON_LENGTH + 1) }, "reason"],
    ] as const) {
      expect(failure(createRoutineProposal(draft(override), office, camille))).toMatchObject({
        code: "invalid",
        field,
      });
    }
  });
});
