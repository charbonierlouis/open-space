import { describe, expect, it } from "vitest";
import {
  PROJECT_TEXT,
  chooseProject,
  projectChoiceView,
  projectListState,
  reconcileOther,
  shouldMarkUnavailableOnUnlink,
  shouldRefreshOnLink,
  type ProjectListState,
} from "./project-choice-view";

const listed = (names: string[], truncated = false): ProjectListState => ({
  status: "listed",
  names,
  truncated,
});
const LOADING: ProjectListState = { status: "loading" };
const UNAVAILABLE: ProjectListState = { status: "unavailable" };

describe("projectListState", () => {
  it("pas encore de réponse : chargement", () => {
    expect(projectListState(null)).toEqual(LOADING);
  });

  it("liste reçue ou indisponible : l'état correspondant", () => {
    expect(projectListState({ status: "listed", names: ["a"], truncated: true })).toEqual(
      listed(["a"], true),
    );
    expect(projectListState({ status: "unavailable" })).toEqual(UNAVAILABLE);
  });
});

describe("projectChoiceView : liste", () => {
  it("propose d'abord une invite, puis les projets, puis « Autre… »", () => {
    const view = projectChoiceView(listed(["alpha", "beta"]), "", false);
    expect(view.select?.options).toEqual([
      { value: "", label: "Choisir un projet…" },
      { value: "0", label: "alpha" },
      { value: "1", label: "beta" },
      { value: "other", label: "Autre…" },
    ]);
    expect(view.select?.value).toBe("");
    expect(view.showInput).toBe(false);
    expect(view.message).toBeNull();
    expect(view.loading).toBe(false);
    expect(view.canRefresh).toBe(true);
  });

  it("sélectionne le projet dont le nom est la valeur du formulaire", () => {
    const view = projectChoiceView(listed(["alpha", "beta"]), "beta", false);
    expect(view.select?.value).toBe("1");
    expect(view.showInput).toBe(false);
  });

  it("un projet absent de la liste (valeur déjà saisie) passe en saisie libre", () => {
    const view = projectChoiceView(listed(["alpha"]), "autre-projet", false);
    expect(view.select?.value).toBe("other");
    expect(view.showInput).toBe(true);
  });

  it("« Autre… » choisi : la saisie est visible même vide ou égale à un projet listé", () => {
    expect(projectChoiceView(listed(["alpha"]), "", true)).toMatchObject({
      select: { value: "other" },
      showInput: true,
    });
    expect(projectChoiceView(listed(["alpha"]), "alpha", true).select?.value).toBe("other");
  });

  it("un nom de projet « other » ou numérique ne se confond pas avec les valeurs des options", () => {
    const view = projectChoiceView(listed(["other", "1", ""].filter(Boolean)), "other", false);
    expect(view.select?.value).toBe("0");
    expect(view.select?.options.map((o) => o.value)).toEqual(["", "0", "1", "other"]);
  });

  it("liste coupée : prévient et rappelle « Autre… »", () => {
    const view = projectChoiceView(listed(["a", "b"], true), "", false);
    expect(view.message).toEqual({
      text: "Seuls les 2 premiers projets sont listés : choisissez « Autre… » pour taper un autre nom.",
      tone: "info",
    });
  });
});

describe("projectChoiceView : repli sur la saisie libre", () => {
  it("chargement : message, saisie disponible, pas de liste, pas d'actualisation", () => {
    const view = projectChoiceView(LOADING, "", false);
    expect(view).toMatchObject({
      select: null,
      showInput: true,
      loading: true,
      canRefresh: false,
      message: { text: "Recherche des projets de votre ordinateur…", tone: "info" },
    });
  });

  it("liste vide : message d'aide, saisie libre", () => {
    const view = projectChoiceView(listed([]), "", false);
    expect(view.select).toBeNull();
    expect(view.showInput).toBe(true);
    expect(view.canRefresh).toBe(true);
    expect(view.message?.text).toBe(
      "Aucun projet trouvé dans le dossier des espaces de travail de votre ordinateur (par défaut ~/OpenSpace). Créez-y un dossier, puis Actualiser.",
    );
  });

  it("indisponible : message, saisie libre, actualisation possible", () => {
    const view = projectChoiceView(UNAVAILABLE, "", false);
    expect(view.select).toBeNull();
    expect(view.showInput).toBe(true);
    expect(view.canRefresh).toBe(true);
    expect(view.message).toEqual({
      text: "Ordinateur non relié : tapez le nom du dossier.",
      tone: "warning",
    });
  });
});

describe("chooseProject", () => {
  const names = ["alpha", "beta"];

  it("un projet de la liste fixe le dossier et referme la saisie libre", () => {
    expect(chooseProject("1", names)).toEqual({ workingDirectory: "beta", other: false });
  });

  it("l'invite vide le champ", () => {
    expect(chooseProject("", names)).toEqual({ workingDirectory: "", other: false });
  });

  it("« Autre… » ouvre la saisie sans toucher à la valeur", () => {
    expect(chooseProject("other", names)).toEqual({ workingDirectory: null, other: true });
  });

  it("une valeur inconnue (index hors liste) revient à l'invite", () => {
    expect(chooseProject("9", names)).toEqual({ workingDirectory: "", other: false });
    expect(chooseProject("x", names)).toEqual({ workingDirectory: "", other: false });
  });
});

describe("reconcileOther : « Autre… » suit les remises à zéro du formulaire", () => {
  it("valeur remise à zéro de l'extérieur : « Autre… » est refermé", () => {
    expect(reconcileOther({ other: true, known: "mon-projet", value: "" })).toEqual({
      other: false,
      known: "",
    });
  });

  it("valeur effacée à la saisie (déjà connue du champ) : « Autre… » reste ouvert", () => {
    expect(reconcileOther({ other: true, known: "", value: "" })).toEqual({
      other: true,
      known: "",
    });
  });

  it("valeur changée de l'extérieur mais non vide : « Autre… » inchangé", () => {
    expect(reconcileOther({ other: true, known: "a", value: "b" })).toEqual({
      other: true,
      known: "b",
    });
  });
});

describe("shouldRefreshOnLink : liste redemandée au retour de la liaison", () => {
  it("liaison rétablie alors que la liste est indisponible : oui", () => {
    expect(shouldRefreshOnLink(false, true, UNAVAILABLE)).toBe(true);
  });

  it("liaison déjà établie, ou perdue : non", () => {
    expect(shouldRefreshOnLink(true, true, UNAVAILABLE)).toBe(false);
    expect(shouldRefreshOnLink(true, false, UNAVAILABLE)).toBe(false);
  });

  it("liaison rétablie : la liste est redemandée quel que soit son état", () => {
    expect(shouldRefreshOnLink(false, true, { status: "loading" })).toBe(true);
    expect(
      shouldRefreshOnLink(false, true, { status: "listed", names: ["a"], truncated: false }),
    ).toBe(true);
  });
});

describe("shouldMarkUnavailableOnUnlink : liste périmée à la perte de la liaison", () => {
  it("liaison perdue : la liste reçue devient indisponible", () => {
    expect(
      shouldMarkUnavailableOnUnlink(true, false, {
        status: "listed",
        names: ["a"],
        truncated: false,
      }),
    ).toBe(true);
  });

  it("liaison inchangée, rétablie, ou liste déjà indisponible : non", () => {
    const listedState: ProjectListState = { status: "listed", names: ["a"], truncated: false };
    expect(shouldMarkUnavailableOnUnlink(false, false, listedState)).toBe(false);
    expect(shouldMarkUnavailableOnUnlink(false, true, listedState)).toBe(false);
    expect(shouldMarkUnavailableOnUnlink(true, false, UNAVAILABLE)).toBe(false);
  });
});

describe("textes", () => {
  it("langage simple : pas de mots techniques", () => {
    const all = [
      ...Object.values(PROJECT_TEXT),
      projectChoiceView(UNAVAILABLE, "", false).message?.text ?? "",
    ].join(" ");
    expect(all).not.toMatch(/\b(token|bridge|workingDirectory|protocole)\b/i);
  });
});
