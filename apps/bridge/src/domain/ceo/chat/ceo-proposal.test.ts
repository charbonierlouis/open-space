import {
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  MAX_CEO_REASON_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { chatContext } from "../../../testing/ceo-chat-fixtures";
import { validateCeoProposal } from "./ceo-proposal";

const valid = {
  title: "Corriger le bouton",
  description: "Le bouton ne répond plus.",
  officeId: "o1",
  agentId: "a1",
  reason: "Ada connaît le front.",
};
const context = chatContext();
const refused = (raw: unknown) => {
  const verdict = validateCeoProposal(raw, context);
  expect(verdict.ok).toBe(false);
  return verdict.ok ? "" : verdict.message;
};

describe("validateCeoProposal", () => {
  it("accepte une proposition conforme", () => {
    expect(validateCeoProposal(valid, context)).toEqual({ ok: true, proposal: valid });
  });

  it("rogne les textes et retire une description vide", () => {
    const verdict = validateCeoProposal(
      { ...valid, title: "  Titre  ", reason: " Raison ", description: "   " },
      context,
    );
    expect(verdict).toEqual({
      ok: true,
      proposal: { title: "Titre", reason: "Raison", officeId: "o1", agentId: "a1" },
    });
  });

  it("accepte l'absence de description", () => {
    const without = Object.fromEntries(
      Object.entries(valid).filter(([key]) => key !== "description"),
    );
    expect(validateCeoProposal(without, context)).toEqual({ ok: true, proposal: without });
  });

  it("neutralise les caractères de contrôle (saut de ligne conservé dans la description)", () => {
    const verdict = validateCeoProposal(
      { ...valid, title: "a\nb‮", description: "l1\nl2\u0007", reason: "r\u0000" },
      context,
    );
    expect(verdict).toEqual({
      ok: true,
      proposal: {
        ...valid,
        title: "a[U+000A]b[U+202E]",
        description: "l1\nl2[U+0007]",
        reason: "r[U+0000]",
      },
    });
  });

  it("retire les champs superflus", () => {
    const verdict = validateCeoProposal({ ...valid, extra: "x" }, context);
    expect(verdict).toEqual({ ok: true, proposal: valid });
  });

  it("refuse ce qui n'est pas un objet", () => {
    for (const raw of [null, undefined, "x", 3, [valid]]) refused(raw);
  });

  it("refuse un titre ou une raison absents, vides ou trop longs", () => {
    refused({ ...valid, title: "" });
    refused({ ...valid, title: "   " });
    refused({ ...valid, title: 3 });
    refused({ ...valid, title: "t".repeat(MAX_CEO_PROPOSAL_TITLE_LENGTH + 1) });
    refused({ ...valid, reason: "" });
    refused({ ...valid, reason: undefined });
    refused({ ...valid, reason: "r".repeat(MAX_CEO_REASON_LENGTH + 1) });
  });

  it("accepte les bornes exactes", () => {
    const edge = {
      ...valid,
      title: "t".repeat(MAX_CEO_PROPOSAL_TITLE_LENGTH),
      reason: "r".repeat(MAX_CEO_REASON_LENGTH),
      description: "d".repeat(MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH),
    };
    expect(validateCeoProposal(edge, context)).toEqual({ ok: true, proposal: edge });
  });

  it("refuse une description invalide ou trop longue", () => {
    refused({ ...valid, description: 3 });
    refused({ ...valid, description: "d".repeat(MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH + 1) });
  });

  it("refuse un agent absent de l'équipe, sans reprendre sa valeur", () => {
    const message = refused({ ...valid, agentId: "SECRET" });
    expect(message).not.toContain("SECRET");
    refused({ ...valid, agentId: 3 });
  });

  it("refuse un bureau qui n'est pas celui de l'agent", () => {
    refused({ ...valid, officeId: "o2" });
  });

  it("refuse un bureau absent de context.offices même s'il est celui de l'agent", () => {
    const sparse = chatContext({ offices: [{ officeId: "o2", name: "Labo", project: "" }] });
    expect(validateCeoProposal(valid, sparse).ok).toBe(false);
  });
});
