import { describe, expect, it } from "vitest";
import { AGENT_COLORS } from "../domain/agent-palette";
import {
  CAPABILITIES_HINT,
  CAPABILITY_CHOICES,
  capabilityBadge,
  STARTER_TEMPLATES,
  applyTemplate,
  describeCreationFailure,
  emptyForm,
  formToDraft,
  previewCard,
  toggleCapability,
} from "./custom-agent-form-view";

describe("formulaire « Créer un agent »", () => {
  it("propose les quatre modèles de départ", () => {
    expect(STARTER_TEMPLATES.map((template) => template.label)).toEqual([
      "Développeur",
      "Relecteur",
      "Rédacteur",
      "Testeur",
    ]);
  });

  it("dit les capacités en mots simples, avec Automatique pour la lecture seulement", () => {
    expect(CAPABILITY_CHOICES.map((c) => [c.id, c.label, c.badge])).toEqual([
      ["read", "Lire vos fichiers", "Automatique"],
      ["edit", "Modifier des fichiers", "Vous demande avant"],
      ["web", "Consulter des sites web", "Vous demande avant"],
      ["commands", "Lancer des commandes", "Vous demande avant"],
    ]);
  });

  it("une capacité non cochée affiche « Jamais » : ni demandée, ni exécutée (#69)", () => {
    const form = emptyForm();
    const badges = CAPABILITY_CHOICES.map((choice) => [choice.id, capabilityBadge(choice, form)]);
    expect(badges).toEqual([
      ["read", "Automatique"],
      ["edit", "Jamais"],
      ["web", "Jamais"],
      ["commands", "Jamais"],
    ]);
    const withCommands = toggleCapability(form, "commands");
    expect(
      CAPABILITY_CHOICES.map((choice) => [choice.id, capabilityBadge(choice, withCommands)]),
    ).toContainEqual(["commands", "Vous demande avant"]);
  });

  it("décocher la lecture l'affiche aussi « Jamais »", () => {
    const form = toggleCapability(emptyForm(), "read");
    expect(capabilityBadge(CAPABILITY_CHOICES[0]!, form)).toBe("Jamais");
  });

  it("l'aide du formulaire ne promet plus l'accord pour tout : ce qui n'est pas coché est interdit", () => {
    expect(CAPABILITIES_HINT).toBe(
      "Ce que vous ne cochez pas lui est interdit : il ou elle ne le fera jamais.",
    );
    expect(CAPABILITIES_HINT).not.toMatch(/toute autre action/i);
  });

  it("ne propose plus de « Rapidité » : le choix est le modèle Claude (#125)", () => {
    expect(Object.keys(emptyForm())).not.toContain("speed");
    expect(emptyForm().model).toBe("sonnet");
  });

  it("n'emploie jamais de jargon technique dans les libellés", () => {
    const text = JSON.stringify([CAPABILITY_CHOICES, STARTER_TEMPLATES]);
    expect(text).not.toMatch(/allowedTools|\btools?\b|\bmodel\b|prompt/i);
  });

  it("démarre vide : lecture cochée, Sonnet, première couleur", () => {
    expect(emptyForm()).toMatchObject({
      name: "",
      jobTitle: "",
      instructions: "",
      capabilities: ["read"],
      model: "sonnet",
      color: AGENT_COLORS[0],
    });
  });

  it("un modèle remplit métier, consignes et capacités mais garde le nom et la couleur", () => {
    const form = { ...emptyForm(), name: "Margaux", color: AGENT_COLORS[3]! };
    const next = applyTemplate(form, "writer");
    expect(next.name).toBe("Margaux");
    expect(next.color).toBe(AGENT_COLORS[3]);
    expect(next.jobTitle).not.toBe("");
    expect(next.instructions).not.toBe("");
    expect(next.capabilities).toEqual(
      STARTER_TEMPLATES.find((t) => t.id === "writer")!.capabilities,
    );
    expect(applyTemplate(form, "inconnu")).toBe(form);
  });

  it("le modèle choisi part dans le brouillon", () => {
    const form = { ...emptyForm(), name: "Léa", model: "haiku" as const };
    expect(formToDraft(form).model).toBe("haiku");
    expect(formToDraft({ ...form, model: "default" }).model).toBe("default");
  });

  it("un modèle grisé (non accessible au compte) se replie sur « Par défaut » dans le brouillon", () => {
    const form = { ...emptyForm(), name: "Léa" };
    const opusOnly = { status: "known" as const, available: ["opus" as const] };
    expect(formToDraft(form, opusOnly).model).toBe("default");
    expect(formToDraft({ ...form, model: "opus" }, opusOnly).model).toBe("opus");
    expect(formToDraft(form, { status: "unknown" }).model).toBe("sonnet");
  });

  it("coche et décoche une capacité", () => {
    const form = emptyForm();
    const withEdit = toggleCapability(form, "edit");
    expect(withEdit.capabilities).toEqual(["read", "edit"]);
    expect(toggleCapability(withEdit, "edit").capabilities).toEqual(["read"]);
  });

  it("produit le brouillon du domaine", () => {
    const form = { ...emptyForm(), name: "Léa", jobTitle: "Relectrice", instructions: "Relis." };
    expect(formToDraft(form)).toEqual({
      name: "Léa",
      jobTitle: "Relectrice",
      instructions: "Relis.",
      capabilities: ["read"],
      model: "sonnet",
      color: AGENT_COLORS[0],
    });
  });

  it("aperçu en direct : initiale, nom, métier, couleur et capacités qui demandent avant", () => {
    const preview = previewCard({
      ...emptyForm(),
      name: "margaux",
      jobTitle: "Rédactrice SEO",
      capabilities: ["read", "edit", "web"],
    });
    expect(preview).toMatchObject({ name: "margaux", initial: "M", jobTitle: "Rédactrice SEO" });
    expect(preview.capabilities.map((c) => [c.kind, c.asksFirst])).toEqual([
      ["read", false],
      ["edit", true],
      ["web", true],
    ]);
    expect(preview.forbidden.map((capability) => capability.kind)).toEqual(["commands"]);
  });

  it("aperçu sans saisie : valeurs par défaut lisibles", () => {
    expect(previewCard(emptyForm())).toMatchObject({ name: "Votre agent", initial: "V" });
  });

  it("traduit un refus en message par champ ou général", () => {
    expect(
      describeCreationFailure({
        kind: "rejected",
        code: "invalid",
        message: "Nom trop long.",
        field: "name",
      }),
    ).toEqual({ fields: { name: "Nom trop long." }, general: null });
    expect(describeCreationFailure({ kind: "unavailable" }).general).toMatch(/réessayez/i);
  });
});
