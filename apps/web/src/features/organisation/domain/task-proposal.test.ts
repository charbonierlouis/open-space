import { describe, expect, it } from "vitest";
import { MAX_CEO_REASON_LENGTH } from "@open-space/shared/domain";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { MAX_TASK_TITLE_LENGTH } from "./task";
import { createTaskProposal } from "./task-proposal";

const office = officeFixture({ id: "office-web" });
const camille = agentFixture({ id: "camille", officeId: "office-web" });
const draft = (override: Record<string, unknown> = {}) => ({
  title: "Page FAQ",
  description: "Rédiger une page FAQ.",
  officeId: "office-web",
  agentId: "camille",
  reason: "Camille connaît le site.",
  ...override,
});

describe("createTaskProposal : validation d'une proposition de tâche du CEO", () => {
  it("accepte un agent de l'entreprise rattaché au bureau proposé", () => {
    expect(createTaskProposal(draft(), office, camille)).toEqual({
      ok: true,
      value: {
        title: "Page FAQ",
        description: "Rédiger une page FAQ.",
        officeId: "office-web",
        agentId: "camille",
        reason: "Camille connaît le site.",
      },
    });
  });

  it("rogne les textes et range une description absente ou blanche en `null`", () => {
    const blank = createTaskProposal(
      draft({ title: "  Page FAQ ", reason: " Parce que. ", description: "   " }),
      office,
      camille,
    );
    expect(blank).toMatchObject({
      ok: true,
      value: { title: "Page FAQ", reason: "Parce que.", description: null },
    });
    const { description: _omitted, ...withoutDescription } = draft();
    void _omitted;
    expect(createTaskProposal(withoutDescription, office, camille)).toMatchObject({
      ok: true,
      value: { description: null },
    });
  });

  it("refuse un bureau inconnu de l'entreprise (unknown_reference sur officeId)", () => {
    expect(createTaskProposal(draft(), null, camille)).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "officeId" },
    });
  });

  it("refuse un agent inconnu de l'entreprise (unknown_reference sur agentId)", () => {
    expect(createTaskProposal(draft(), office, null)).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "agentId" },
    });
  });

  it("refuse un agent qui n'appartient pas au bureau proposé", () => {
    const elsewhere = agentFixture({ id: "camille", officeId: "office-data" });
    expect(createTaskProposal(draft(), office, elsewhere)).toMatchObject({
      ok: false,
      error: { code: "agent_not_in_office" },
    });
    const loose = agentFixture({ id: "camille", officeId: null });
    expect(createTaskProposal(draft(), office, loose)).toMatchObject({
      ok: false,
      error: { code: "agent_not_in_office" },
    });
  });

  it("refuse de proposer la tâche au CEO lui-même", () => {
    const ceo = agentFixture({ id: "camille", kind: "ceo", officeId: "office-web" });
    expect(createTaskProposal(draft(), office, ceo)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "agentId" },
    });
  });

  it("applique les bornes d'une tâche au titre et à la description", () => {
    expect(
      createTaskProposal(draft({ title: "x".repeat(MAX_TASK_TITLE_LENGTH + 1) }), office, camille),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "title" } });
    expect(createTaskProposal(draft({ title: "  " }), office, camille)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "title" },
    });
    expect(
      createTaskProposal(draft({ description: "x".repeat(20_001) }), office, camille),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "description" } });
  });

  it("exige une raison non vide, bornée", () => {
    expect(createTaskProposal(draft({ reason: " " }), office, camille)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "reason" },
    });
    expect(
      createTaskProposal(draft({ reason: "x".repeat(MAX_CEO_REASON_LENGTH + 1) }), office, camille),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "reason" } });
  });
});
