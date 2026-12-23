import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import {
  CEO_OFFICE_NAME,
  engageCeo,
  ensureAgentNotCeo,
  ensureOfficeAcceptsHires,
  ensureOfficeNotCeo,
  isCeoAgent,
  isCeoOffice,
  openCeoOffice,
} from "./ceo";
import { MAX_SEATS } from "./office";

const creation = { id: "office-ceo", now: 5_000 };

const opened = (existing = [] as Parameters<typeof openCeoOffice>[1]) => {
  const result = openCeoOffice(creation, existing);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("openCeoOffice", () => {
  it("crée le bureau du CEO : type ceo, sans projet, le plus grand effectif, ambiance fixe", () => {
    expect(opened()).toEqual({
      id: "office-ceo",
      kind: "ceo",
      name: CEO_OFFICE_NAME,
      workingDirectory: "",
      seats: MAX_SEATS,
      slot: { x: 0, y: 0 },
      ambiance: "carpet",
      toolAccess: { mode: "inherit" },
      guidelines: [],
      createdAt: 5_000,
      updatedAt: 5_000,
    });
  });

  it("étage vide : l'emplacement réservé est l'origine", () => {
    expect(opened().slot).toEqual({ x: 0, y: 0 });
  });

  it("étage déjà occupé : premier emplacement libre voisin, jamais celui d'un bureau existant", () => {
    const existing = [officeFixture({ id: "o1", slot: { x: 0, y: 0 } })];
    const office = opened(existing);
    expect(office.slot).not.toEqual({ x: 0, y: 0 });
    expect(office.slot).toEqual({ x: 0, y: -1 });
  });

  it("refuse un second bureau du CEO dans l'entreprise (exactement un)", () => {
    const existing = [officeFixture({ id: "o1", kind: "ceo" })];
    expect(openCeoOffice(creation, existing)).toMatchObject({
      ok: false,
      error: { code: "ceo_office_exists" },
    });
  });
});

describe("engageCeo", () => {
  it("crée l'agent CEO : type ceo, dans son bureau, sans outil de fichiers", () => {
    const office = opened();
    const ceo = engageCeo({ id: "agent-ceo", now: 5_000 }, office);
    expect(ceo).toMatchObject({
      id: "agent-ceo",
      kind: "ceo",
      officeId: "office-ceo",
      allowedTools: [],
      toolAccess: { mode: "inherit" },
      toolApproval: "ask_always",
      createdAt: 5_000,
      updatedAt: 5_000,
    });
    expect(ceo.name).not.toBe("");
    expect(ceo.systemPrompt).not.toBe("");
  });
});

describe("types", () => {
  it("reconnaît le bureau et l'agent du CEO", () => {
    expect(isCeoOffice(officeFixture({ kind: "ceo" }))).toBe(true);
    expect(isCeoOffice(officeFixture({ kind: "standard" }))).toBe(false);
    expect(isCeoAgent(agentFixture({ kind: "ceo" }))).toBe(true);
    expect(isCeoAgent(agentFixture({ kind: "hired" }))).toBe(false);
  });
});

describe("gardes du CEO", () => {
  it("le bureau du CEO ne se renomme, ne change d'ambiance, ne se déplace ni ne se supprime", () => {
    expect(ensureOfficeNotCeo(officeFixture({ kind: "ceo" }))).toMatchObject({
      ok: false,
      error: { code: "ceo_office_locked" },
    });
    expect(ensureOfficeNotCeo(officeFixture())).toEqual({ ok: true, value: undefined });
  });

  it("on n'embauche pas dans le bureau du CEO", () => {
    expect(ensureOfficeAcceptsHires(officeFixture({ kind: "ceo" }))).toMatchObject({
      ok: false,
      error: { code: "ceo_office_no_hiring" },
    });
    expect(ensureOfficeAcceptsHires(officeFixture())).toEqual({ ok: true, value: undefined });
  });

  it("le CEO ne se modifie, ne se déplace ni ne se renvoie", () => {
    expect(ensureAgentNotCeo(agentFixture({ kind: "ceo" }))).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
    expect(ensureAgentNotCeo(agentFixture())).toEqual({ ok: true, value: undefined });
  });
});
