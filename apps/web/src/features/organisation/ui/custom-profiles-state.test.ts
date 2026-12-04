import { describe, expect, it } from "vitest";
import type { OrganisationApiFailure } from "../application/organisation-api";
import { createCustomProfile, customProfileToRecruitment } from "../domain/custom-profile";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import { err, ok } from "../domain/result";
import { listFromRead, settleCreation } from "./custom-profiles-state";

const draft = {
  name: "Léa",
  jobTitle: "Relectrice",
  instructions: "Tu relis.",
  capabilities: ["read"] as const,
  model: "haiku" as const,
  color: "#3b82f6",
};
const made = (id: string): RecruitmentProfile => {
  const created = createCustomProfile({ id, now: 1 }, { ...draft, capabilities: ["read"] });
  if (!created.ok) throw new Error("valide");
  return customProfileToRecruitment(created.value);
};
const unavailable: OrganisationApiFailure = { kind: "unavailable" };

describe("settleCreation : un échec « indisponible » peut cacher une création réussie", () => {
  const input = { ...draft, capabilities: [...draft.capabilities] };

  it("succès : ajoute le profil créé", () => {
    const created = made("a");
    expect(settleCreation(ok(created), input, [], null)).toEqual({
      result: ok(created),
      profiles: [created],
    });
  });

  it("indisponible mais le profil est apparu : succès, liste rafraîchie", () => {
    const appeared = made("b");
    const outcome = settleCreation(err(unavailable), input, [], ok([appeared]));
    expect(outcome).toEqual({ result: ok(appeared), profiles: [appeared] });
  });

  it("indisponible et profil absent de la relecture : l'erreur reste, liste rafraîchie", () => {
    const other = { ...made("c"), jobTitle: "Autre métier" };
    expect(settleCreation(err(unavailable), input, [], ok([other]))).toEqual({
      result: err(unavailable),
      profiles: [other],
    });
  });

  it("un profil déjà présent avant n'est pas pris pour la création", () => {
    const before = made("d");
    expect(settleCreation(err(unavailable), input, [before], ok([before]))).toEqual({
      result: err(unavailable),
      profiles: [before],
    });
  });

  it("indisponible et relecture impossible : l'erreur, liste inchangée", () => {
    expect(settleCreation(err(unavailable), input, [], err(unavailable))).toEqual({
      result: err(unavailable),
      profiles: [],
    });
  });

  it("refus : l'erreur telle quelle", () => {
    const rejected: OrganisationApiFailure = { kind: "rejected", code: "invalid", message: "Non." };
    expect(settleCreation(err(rejected), input, [], null)).toEqual({
      result: err(rejected),
      profiles: [],
    });
  });
});

describe("listFromRead : « Mes agents » à l'ouverture", () => {
  it("garde les profils créés par vous", () => {
    const mine = made("a");
    const builtin = { ...made("z"), createdByUser: false };
    expect(listFromRead(ok([builtin, mine]))).toEqual({ status: "ready", profiles: [mine] });
  });

  it("lecture en échec : état d'erreur avec « Réessayer », pas une liste vide", () => {
    expect(listFromRead(err(unavailable))).toEqual({
      status: "error",
      message: "Vos agents n'ont pas pu être chargés.",
      retryLabel: "Réessayer",
    });
  });
});
