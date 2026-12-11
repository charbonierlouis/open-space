import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { toolLinkView, unavailableToolsByTask, unavailableToolsView } from "./tool-link-view";

const docs = toolFixture();
const view = (status?: Parameters<typeof toolLinkView>[1]["report"], bridgeLinked = true) =>
  toolLinkView(docs, { bridgeLinked, report: status });

describe("toolLinkView : statut d'un outil sur l'ordinateur", () => {
  it("sans liaison avec le bridge : « Bridge non relié », rien à demander", () => {
    expect(view({ toolId: "docs", status: "linked" }, false)).toMatchObject({
      label: "Bridge non relié",
      linked: false,
      action: null,
    });
  });

  it("bridge relié, état pas encore connu : vérification en cours, rien à demander", () => {
    expect(view(undefined)).toMatchObject({ label: "Vérification…", linked: false, action: null });
  });

  it("relié : « Relié », sans action", () => {
    expect(view({ toolId: "docs", status: "linked" })).toEqual({
      label: "Relié",
      detail: null,
      text: "Relié",
      tone: "ok",
      linked: true,
      action: null,
    });
  });

  it("à relier : bouton « Relier »", () => {
    expect(view({ toolId: "docs", status: "unlinked" })).toMatchObject({
      label: "À relier",
      tone: "warning",
      action: { label: "Relier", accessibleLabel: "Relier Documentation" },
    });
  });

  it("en attente de l'accord sur l'ordinateur : on le dit, pas de nouveau bouton", () => {
    expect(view({ toolId: "docs", status: "awaiting_local_approval" })).toMatchObject({
      label: "Confirmez la demande sur votre ordinateur",
      action: null,
    });
  });

  it("connexion en cours dans le navigateur : consigne en texte, aucun bouton", () => {
    expect(view({ toolId: "docs", status: "connecting" })).toMatchObject({
      label: "Terminez la connexion dans votre navigateur",
      text: "Terminez la connexion dans votre navigateur",
      tone: "warning",
      linked: false,
      action: null,
    });
  });

  it("bridge à lancer dans un terminal : on peut réessayer", () => {
    expect(
      view({
        toolId: "docs",
        status: "awaiting_local_approval",
        message: "lancez le bridge dans un terminal pour relier cet outil",
      }),
    ).toMatchObject({ action: { label: "Relier", accessibleLabel: "Relier Documentation" } });
  });

  it("délai dépassé : « À relier » avec le bouton", () => {
    expect(view({ toolId: "docs", status: "unlinked", message: "délai dépassé" })).toMatchObject({
      label: "À relier",
      action: { label: "Relier" },
    });
  });

  it("modifié : à relier de nouveau, avec le bouton", () => {
    expect(view({ toolId: "docs", status: "changed" })).toMatchObject({
      label: "Modifié : à relier de nouveau",
      action: { label: "Relier" },
    });
  });

  it("jeton expiré : bouton pour relier de nouveau", () => {
    expect(view({ toolId: "docs", status: "expired" })).toMatchObject({
      label: "Jeton expiré",
      tone: "error",
      action: { label: "Relier" },
    });
  });

  it("injoignable : pas de bouton (relier ne change rien)", () => {
    expect(view({ toolId: "docs", status: "unreachable" })).toMatchObject({
      label: "Injoignable",
      tone: "error",
      action: null,
    });
  });

  it("invalide : refusé par le bridge, pas de bouton", () => {
    expect(view({ toolId: "docs", status: "invalid" })).toMatchObject({
      label: "Invalide",
      tone: "error",
      action: null,
    });
  });

  it("navigateur ou autre outil non pris en charge : « Bientôt disponible »", () => {
    expect(view({ toolId: "docs", status: "unsupported" })).toMatchObject({
      label: "Bientôt disponible",
      tone: "neutral",
      action: null,
    });
  });

  it("le message du bridge devient le détail, et le texte le reprend", () => {
    const result = view({ toolId: "docs", status: "invalid", message: "Programme introuvable." });
    expect(result.detail).toBe("Programme introuvable.");
    expect(result.text).toBe("Invalide : Programme introuvable.");
  });

  it("un message identique à l'étiquette n'est pas répété", () => {
    expect(view({ toolId: "docs", status: "linked", message: "Relié" }).text).toBe("Relié");
  });
});

describe("unavailableToolsView : outils qu'une tâche n'a pas pu utiliser", () => {
  const slack = toolFixture({ id: "slack", name: "Slack" });

  it("nomme chaque outil et dit pourquoi", () => {
    expect(
      unavailableToolsView(
        [
          { toolId: "slack", status: "unlinked" },
          { toolId: "docs", status: "expired", message: "Jeton refusé." },
        ],
        [docs, slack],
      ),
    ).toEqual([
      { toolId: "slack", name: "Slack", text: "À relier" },
      { toolId: "docs", name: "Documentation", text: "Jeton expiré : Jeton refusé." },
    ]);
  });

  it("un outil retiré du catalogue garde son identifiant", () => {
    expect(unavailableToolsView([{ toolId: "ancien", status: "unlinked" }], [])).toEqual([
      { toolId: "ancien", name: "ancien", text: "À relier" },
    ]);
  });

  it("aucun rapport : rien à afficher", () => {
    expect(unavailableToolsView([], [docs])).toEqual([]);
  });
});

describe("unavailableToolsByTask : constats de toutes les tâches", () => {
  it("traduit chaque tâche, en nommant les outils connus", () => {
    expect(
      unavailableToolsByTask({ t1: [{ toolId: "docs", status: "unlinked" }] }, [docs]),
    ).toEqual({ t1: [{ toolId: "docs", name: "Documentation", text: "À relier" }] });
  });

  it("sans catalogue, l'identifiant sert de nom", () => {
    expect(unavailableToolsByTask({ t1: [{ toolId: "slack", status: "changed" }] })).toEqual({
      t1: [{ toolId: "slack", name: "slack", text: "Modifié : à relier de nouveau" }],
    });
  });
});
