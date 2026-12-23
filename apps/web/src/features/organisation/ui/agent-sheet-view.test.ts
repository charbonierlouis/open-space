import { describe, expect, it } from "vitest";
import { AGENT_COLORS } from "../domain/agent-palette";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import {
  APPROVAL_CHOICES,
  arrivalLabel,
  canChooseApproval,
  colorChoices,
  COLOR_NAMES,
  describeAgentFailure,
  dismissCopy,
  effectiveOfficeId,
  officeSelectValue,
  dismissedMessage,
  dismissEscape,
  failureAfterEdit,
  firstInvalidAgentField,
  formFromAgent,
  isSheetEditable,
  officeChoices,
  pendingChanges,
  rebaseForm,
  saveLabel,
  sheetEscape,
  viewPost,
} from "./agent-sheet-view";

const studio = officeFixture({ id: "a", name: "Studio Web", seats: 3 });
const data = officeFixture({ id: "b", name: "Data", seats: 2, slot: { x: 1, y: 0 } });
const ada = agentFixture({
  id: "ada",
  name: "Ada",
  role: "Développeuse",
  officeId: "a",
  systemPrompt: "Tu es Ada.",
  toolApproval: "auto_read_only",
  appearance: { color: "#3b82f6" },
});

describe("formulaire de la fiche", () => {
  it("part des valeurs de l'agent", () => {
    expect(formFromAgent(ada)).toEqual({
      name: "Ada",
      role: "Développeuse",
      color: "#3b82f6",
      officeId: "a",
      toolApproval: "auto_read_only",
      systemPrompt: "Tu es Ada.",
    });
  });

  it("aucune modification tant que rien ne change", () => {
    expect(pendingChanges(ada, formFromAgent(ada))).toEqual({ changes: {}, count: 0 });
  });

  it("compte et envoie seulement les champs modifiés", () => {
    const form = { ...formFromAgent(ada), name: "Rose", color: "#ec4899", officeId: "b" };
    expect(pendingChanges(ada, form)).toEqual({
      changes: { name: "Rose", appearance: { color: "#ec4899" } },
      officeId: "b",
      count: 3,
    });
  });

  it("couvre la façon de travailler, le métier et les consignes", () => {
    const form = {
      ...formFromAgent(ada),
      role: "Cheffe de projet",
      toolApproval: "ask_always" as const,
      systemPrompt: "Sois brève.",
    };
    expect(pendingChanges(ada, form)).toEqual({
      changes: {
        role: "Cheffe de projet",
        toolApproval: "ask_always",
        systemPrompt: "Sois brève.",
      },
      count: 3,
    });
  });

  it("un espace en trop autour du prénom n'est pas une modification ; une couleur en majuscules non plus", () => {
    const form = { ...formFromAgent(ada), name: "  Ada ", color: "#3B82F6" };
    expect(pendingChanges(ada, form).count).toBe(0);
  });

  it("un prénom vidé est une modification (le domaine le refusera, champ par champ)", () => {
    expect(pendingChanges(ada, { ...formFromAgent(ada), name: "  " })).toMatchObject({
      changes: { name: "  " },
      count: 1,
    });
  });
});

describe("saveLabel", () => {
  it("« Enregistrer » seul, puis « Enregistrer · N modification(s) »", () => {
    expect(saveLabel(0)).toBe("Enregistrer");
    expect(saveLabel(1)).toBe("Enregistrer · 1 modification");
    expect(saveLabel(3)).toBe("Enregistrer · 3 modifications");
  });
});

describe("façon de travailler : réservée aux agents non restreints (#187)", () => {
  it("un agent d'avant #69 (non restreint) peut la choisir", () => {
    expect(canChooseApproval(agentFixture())).toBe(true);
  });

  it("un agent restreint non : la politique découle de ses capacités", () => {
    expect(canChooseApproval(agentFixture({ requestableTools: [] }))).toBe(false);
    expect(canChooseApproval(agentFixture({ requestableTools: ["Edit"] }))).toBe(false);
  });

  it("le CEO non plus", () => {
    expect(canChooseApproval(agentFixture({ kind: "ceo" }))).toBe(false);
  });

  it("l'enregistrement d'un agent restreint n'envoie jamais la politique, inchangée", () => {
    const restricted = agentFixture({ requestableTools: [], officeId: "a" });
    const form = { ...formFromAgent(restricted), name: "Rose" };
    expect(pendingChanges(restricted, form).changes).toEqual({ name: "Rose" });
  });
});

describe("façon de travailler : vocabulaire grand public", () => {
  it("deux choix, avec les libellés de la maquette", () => {
    expect(APPROVAL_CHOICES.map(({ value, label }) => [value, label])).toEqual([
      ["ask_always", "Me demander avant chaque action"],
      ["auto_read_only", "Lire librement, demander pour le reste"],
    ]);
  });

  it("aucun libellé de la fiche ne montre le jargon technique", () => {
    const texts = [
      ...APPROVAL_CHOICES.flatMap((choice) => [choice.label, choice.hint]),
      saveLabel(2),
      dismissCopy(ada, "Studio Web").body,
      describeAgentFailure(
        { kind: "rejected", code: "agent_has_open_tasks", message: "x" },
        "save",
        "Ada",
      ).message ?? "",
    ];
    for (const text of texts) expect(text).not.toMatch(/allowedTools|toolApproval|systemPrompt/i);
  });
});

describe("couleurs", () => {
  it("propose la palette, avec la couleur actuelle cochée et un nom lisible", () => {
    const choices = colorChoices("#3b82f6");
    expect(choices.map((choice) => choice.color)).toEqual([...AGENT_COLORS]);
    expect(choices.filter((choice) => choice.selected).map((choice) => choice.color)).toEqual([
      "#3b82f6",
    ]);
    expect(choices.every((choice) => choice.name.length > 0)).toBe(true);
  });

  it("nomme la couleur hors palette quand on le précise (#444)", () => {
    const choices = colorChoices("#3b82f6", "#aabbcc", "Couleur de Rose");
    expect(choices.at(-1)).toEqual({ color: "#aabbcc", name: "Couleur de Rose", selected: false });
  });

  it("chaque couleur de la palette a un nom, tous distincts", () => {
    for (const color of AGENT_COLORS) expect(COLOR_NAMES[color]).toBeTruthy();
    expect(new Set(AGENT_COLORS.map((color) => COLOR_NAMES[color])).size).toBe(AGENT_COLORS.length);
  });

  it("garde une couleur hors palette (agent ancien) : elle est proposée en plus, cochée", () => {
    const choices = colorChoices("#010203");
    expect(choices).toHaveLength(AGENT_COLORS.length + 1);
    expect(choices.at(-1)).toMatchObject({
      color: "#010203",
      name: "Couleur actuelle",
      selected: true,
    });
  });

  it("compare sans tenir compte de la casse", () => {
    expect(colorChoices("#3B82F6").filter((choice) => choice.selected)).toHaveLength(1);
  });
});

describe("officeChoices : déplacer au premier poste libre", () => {
  const roster = { a: [ada], b: [agentFixture({ id: "x" }), agentFixture({ id: "y" })] };

  it("un choix par bureau avec ses postes, le bureau actuel marqué", () => {
    expect(officeChoices([studio, data], roster, ada)).toEqual([
      {
        id: "a",
        name: "Studio Web",
        seatsLabel: "1 / 3 postes",
        current: true,
        disabled: false,
        note: null,
      },
      {
        id: "b",
        name: "Data",
        seatsLabel: "2 / 2 postes",
        current: false,
        disabled: true,
        note: "Complet",
      },
    ]);
  });

  it("le bureau actuel reste choisissable même complet", () => {
    const full = { a: [ada, agentFixture({ id: "z" }), agentFixture({ id: "w" })] };
    expect(officeChoices([studio], full, ada)[0]).toMatchObject({ current: true, disabled: false });
  });
});

describe("arrivalLabel : formulation neutre", () => {
  const day = Date.UTC(2026, 10, 25, 12);
  it("« Dans l'équipe depuis le 25 novembre » la même année", () => {
    expect(arrivalLabel(day, Date.UTC(2026, 11, 30), "UTC")).toBe(
      "Dans l'équipe depuis le 25 novembre",
    );
  });

  it("ajoute l'année quand ce n'est pas l'année en cours", () => {
    expect(arrivalLabel(day, Date.UTC(2027, 2, 1), "UTC")).toBe(
      "Dans l'équipe depuis le 25 novembre 2026",
    );
  });

  it("le 1er du mois s'écrit « 1er »", () => {
    expect(arrivalLabel(Date.UTC(2026, 2, 1, 12), Date.UTC(2026, 5, 1), "UTC")).toBe(
      "Dans l'équipe depuis le 1er mars",
    );
  });
});

describe("viewPost : « Voir son poste »", () => {
  it("actif quand l'agent est dans un bureau connu", () => {
    expect(viewPost(ada, [studio, data])).toEqual({ officeId: "a", explanation: null });
  });

  it("désactivé avec une explication sans bureau (ou bureau inconnu)", () => {
    const expected = { officeId: null, explanation: "Cet agent n'a pas de poste dans un bureau." };
    expect(viewPost({ ...ada, officeId: null }, [studio])).toEqual(expected);
    expect(viewPost(ada, [data])).toEqual(expected);
  });
});

describe("renvoi : textes", () => {
  it("demande confirmation en disant ce qui se passe (poste libéré, journal conservé)", () => {
    const copy = dismissCopy(ada, "Studio Web");
    expect(copy.title).toBe("Renvoyer Ada ?");
    expect(copy.body).toBe(
      "Son poste dans « Studio Web » sera libéré. L'historique de son travail reste dans le journal.",
    );
    expect(copy.confirmLabel).toBe("Oui, renvoyer Ada");
    expect(copy.cancelLabel).toBe("Garder Ada");
  });

  it("annonce le départ et le poste libre", () => {
    expect(dismissedMessage("Ada", "Studio Web")).toBe(
      "Ada a quitté « Studio Web ». Un poste est libre.",
    );
    expect(dismissedMessage("Ada", null)).toBe("Ada a quitté l'équipe.");
  });
});

describe("describeAgentFailure : jamais le code technique", () => {
  const rejected = (code: string, message = "message de l'API") =>
    ({ kind: "rejected", code, message }) as const;

  it("agent occupé : explique la tâche en cours, selon l'action", () => {
    expect(describeAgentFailure(rejected("agent_has_open_tasks"), "dismiss", "Ada").message).toBe(
      "Ada a encore des tâches à faire ou en cours : terminez-les ou changez leur responsable avant de renvoyer cet agent.",
    );
    expect(describeAgentFailure(rejected("agent_has_open_tasks"), "save", "Ada").message).toBe(
      "Ada a encore des tâches à faire ou en cours : un agent occupé ne peut pas changer de bureau. Les autres modifications n'ont pas été enregistrées.",
    );
  });

  it("agent introuvable (renvoyé depuis un autre onglet)", () => {
    expect(describeAgentFailure(rejected("not_found"), "save", "Ada").message).toBe(
      "Ada n'est plus dans l'équipe : renvoyé depuis un autre onglet. La liste est à jour.",
    );
  });

  it("bureau complet ou disparu", () => {
    expect(describeAgentFailure(rejected("office_full"), "save", "Ada").message).toBe(
      "Ce bureau n'a plus de poste libre. Choisissez-en un autre.",
    );
    expect(describeAgentFailure(rejected("unknown_reference"), "save", "Ada").message).toBe(
      "Ce bureau n'existe plus. La liste est à jour : choisissez-en un autre.",
    );
  });

  it("autre refus : message de l'API ; panne ; pas prêt", () => {
    expect(describeAgentFailure(rejected("autre", "Texte de l'API."), "save", "Ada").message).toBe(
      "Texte de l'API.",
    );
    expect(describeAgentFailure({ kind: "unavailable" }, "dismiss", "Ada").message).toBe(
      "Le serveur n'a pas répondu : l'action a peut-être été prise en compte (la liste a été relue).",
    );
    expect(describeAgentFailure({ kind: "not_ready" }, "save", "Ada").message).toBe(
      "Données indisponibles : réessayez quand la liste est chargée.",
    );
  });

  it("erreurs de saisie : par champ, le reste dans le message général", () => {
    const view = describeAgentFailure(
      {
        kind: "invalid",
        errors: { name: "Nom vide.", color: "Couleur ?", changes: "Aucune modification." },
      },
      "save",
      "Ada",
    );
    expect(view.fields).toEqual({ name: "Nom vide.", color: "Couleur ?" });
    expect(view.message).toBe("Aucune modification.");
    expect(firstInvalidAgentField(view.fields)).toBe("name");
  });

  it("firstInvalidAgentField suit l'ordre de la fiche", () => {
    expect(firstInvalidAgentField({ systemPrompt: "x", role: "y" })).toBe("role");
    expect(firstInvalidAgentField({})).toBeNull();
  });
});

describe("rebaseForm : une relecture ne perd ni la saisie ni les nouvelles valeurs", () => {
  const base = formFromAgent(ada);

  it("les champs non touchés prennent la nouvelle valeur de l'agent", () => {
    const reread = { ...ada, name: "Ada L.", role: "Cheffe", officeId: "b" };
    expect(rebaseForm(base, base, reread)).toEqual(formFromAgent(reread));
  });

  it("les champs touchés gardent la saisie", () => {
    const form = { ...base, name: "Rose", systemPrompt: "Nouvelles consignes" };
    const reread = { ...ada, name: "Ada L.", role: "Cheffe", systemPrompt: "Autre" };
    expect(rebaseForm(base, form, reread)).toEqual({
      ...formFromAgent(reread),
      name: "Rose",
      systemPrompt: "Nouvelles consignes",
    });
  });

  it("le bureau et la couleur suivent la même règle", () => {
    const reread = { ...ada, officeId: "b", appearance: { color: "#ec4899" } };
    const touched = { ...base, officeId: "c", color: "#06b6d4" };
    expect(rebaseForm(base, touched, reread)).toMatchObject({ officeId: "c", color: "#06b6d4" });
    expect(rebaseForm(base, base, reread)).toMatchObject({ officeId: "b", color: "#ec4899" });
  });

  it("l'agent est restreint entre-temps : la politique touchée est abandonnée (fieldset masqué)", () => {
    const form = { ...base, toolApproval: "ask_always" as const };
    const restricted = { ...ada, requestableTools: [], toolApproval: "auto_read_only" as const };
    expect(rebaseForm(base, form, restricted).toolApproval).toBe("auto_read_only");
    expect(pendingChanges(restricted, rebaseForm(base, form, restricted)).count).toBe(0);
  });

  it("un agent restreint n'envoie jamais la politique, même saisie à la main", () => {
    const restricted = { ...ada, requestableTools: [], toolApproval: "auto_read_only" as const };
    const form = { ...formFromAgent(restricted), toolApproval: "ask_always" as const };
    expect(pendingChanges(restricted, form)).toMatchObject({ changes: {}, count: 0 });
  });

  it("une saisie revenue à la valeur d'origine n'est plus une saisie", () => {
    const reread = { ...ada, role: "Cheffe" };
    expect(rebaseForm(base, { ...base, role: "Développeuse" }, reread).role).toBe("Cheffe");
  });
});

describe("failureAfterEdit : l'erreur d'un champ disparaît dès qu'on le modifie", () => {
  const failure = {
    fields: { name: "Ce champ doit contenir de 1 à 80 caractères.", role: "Trop long." },
    message: null,
  };

  it("efface l'erreur du champ modifié et garde les autres", () => {
    expect(failureAfterEdit(failure, ["name"])).toEqual({
      fields: { role: "Trop long." },
      message: null,
    });
  });

  it("rien à afficher une fois toutes les erreurs corrigées", () => {
    expect(failureAfterEdit({ fields: { name: "x" }, message: null }, ["name"])).toBeNull();
  });

  it("le message général (bureau plein, tâche en cours…) disparaît à la première modification", () => {
    expect(
      failureAfterEdit({ fields: {}, message: "Ce bureau n'a plus de poste libre." }, ["officeId"]),
    ).toBeNull();
  });

  it("sans échec, rien ne change", () => {
    expect(failureAfterEdit(null, ["name"])).toBeNull();
  });
});

describe("Échap dans la fiche", () => {
  it("ferme le tiroir quand rien n'est à perdre", () => {
    expect(sheetEscape(0)).toEqual({ close: true, announce: null });
  });

  it("ne ferme pas avec des modifications non enregistrées, et le dit", () => {
    expect(sheetEscape(2)).toEqual({
      close: false,
      announce: "Modifications non enregistrées : enregistrez ou revenez à la liste.",
    });
  });
});

describe("Échap sur la confirmation d'un renvoi", () => {
  it("renonce au renvoi, sans fermer le tiroir", () => {
    expect(dismissEscape(false)).toEqual({ preventDefault: true, cancel: true });
  });

  it("pendant l'envoi, ne ferme rien et ne renonce pas (le renvoi est parti)", () => {
    expect(dismissEscape(true)).toEqual({ preventDefault: true, cancel: false });
  });
});

describe("constat 2 : le bureau affiché est celui qui est envoyé", () => {
  const offices = [studio, data];

  it("garde l'identifiant choisi s'il existe", () => {
    expect(effectiveOfficeId("b", ada, offices)).toBe("b");
    expect(officeSelectValue("b", offices)).toBe("b");
  });

  it("un bureau disparu : retour au bureau de l'agent", () => {
    expect(effectiveOfficeId("zzz", ada, offices)).toBe("a");
    expect(effectiveOfficeId(null, ada, offices)).toBe("a");
  });

  it("agent sans bureau connu : rien n'est envoyé et la liste affiche le choix vide", () => {
    const orphan = { ...ada, officeId: "ferme" };
    const form = {
      ...formFromAgent(orphan),
      officeId: effectiveOfficeId("ferme", orphan, offices),
    };
    expect(officeSelectValue(form.officeId, offices)).toBe("");
    expect(pendingChanges(orphan, form).count).toBe(0);
  });
});

describe("constat 3 : la couleur enregistrée hors palette reste proposée", () => {
  it("après un clic sur une autre pastille, la couleur d'origine reste dans la liste", () => {
    const choices = colorChoices("#3b82f6", "#010203");
    expect(choices).toHaveLength(AGENT_COLORS.length + 1);
    expect(choices.at(-1)).toMatchObject({ color: "#010203", selected: false });
    expect(choices.filter((choice) => choice.selected).map((choice) => choice.color)).toEqual([
      "#3b82f6",
    ]);
  });
});

describe("constat 4 : un refus qui vise un champ s'affiche sous ce champ", () => {
  const rejectedOn = (field: string) =>
    ({ kind: "rejected", code: "validation", message: "Refusé.", field }) as const;

  it("appearance.color vise la couleur", () => {
    const view = describeAgentFailure(rejectedOn("appearance.color"), "save", "Ada");
    expect(view.fields).toEqual({ color: "Refusé." });
    expect(view.message).toBeNull();
    expect(firstInvalidAgentField(view.fields)).toBe("color");
  });

  it("name et systemPrompt visent leur champ", () => {
    expect(describeAgentFailure(rejectedOn("name"), "save", "Ada").fields).toEqual({
      name: "Refusé.",
    });
    expect(describeAgentFailure(rejectedOn("systemPrompt"), "save", "Ada").fields).toEqual({
      systemPrompt: "Refusé.",
    });
  });

  it("un champ non affiché reste un message général", () => {
    const view = describeAgentFailure(rejectedOn("model"), "save", "Ada");
    expect(view.fields).toEqual({});
    expect(view.message).toBe("Refusé.");
  });
});

describe("constat 7 : renvoi d'un agent sans bureau connu", () => {
  it("n'invente pas de bureau", () => {
    expect(dismissCopy(ada, null).body).toBe(
      "Son poste sera libéré. L'historique de son travail reste dans le journal.",
    );
  });
});

describe("fiche du CEO (#87)", () => {
  const ceoOffice = officeFixture({ id: "ceo", kind: "ceo", workingDirectory: "", seats: 6 });
  const ceo = agentFixture({ id: "c", kind: "ceo", officeId: "ceo", name: "CEO" });

  it("on ne déplace pas un agent vers le bureau du CEO", () => {
    const choices = officeChoices([studio, ceoOffice], { a: [ada] }, ada);
    expect(choices.map((choice) => choice.id)).toEqual(["a"]);
  });

  it("le CEO n'est ni modifiable ni renvoyable ; un agent embauché l'est", () => {
    expect(isSheetEditable(ceo)).toBe(false);
    expect(isSheetEditable(ada)).toBe(true);
  });
});
