import { describe, expect, it } from "vitest";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import {
  MANUAL_UPDATE_COMMAND,
  RESTART_COMMAND,
  UPDATE_REQUIRED_TITLE,
  updateRequiredView,
} from "./update-required-view";

const required = (over: Partial<BridgeState> = {}): BridgeState => ({
  ...INITIAL_BRIDGE_STATE,
  status: "update_required",
  updateCause: "protocol",
  outdated: "bridge",
  maintenance: true,
  launchMode: "desktop",
  ...over,
});

describe("updateRequiredView", () => {
  it("ne s'affiche pas quand aucune mise à jour n'est requise", () => {
    expect(updateRequiredView({ ...INITIAL_BRIDGE_STATE, status: "connected" })).toBeNull();
  });

  it("titre en langage simple, remplace « Versions différentes »", () => {
    expect(UPDATE_REQUIRED_TITLE).toBe("Une mise à jour de l'assistant est nécessaire");
    expect(updateRequiredView(required())?.title).toBe(UPDATE_REQUIRED_TITLE);
  });

  it("application de bureau : bouton « Mettre à jour maintenant », pas de commande", () => {
    const view = updateRequiredView(required())!;
    expect(view.updateButton).toEqual({ label: "Mettre à jour maintenant", disabled: false });
    expect(view.manual).toBeNull();
    expect(view.progress).toBeNull();
    expect(view.confirmation).toBeNull();
  });

  it("ligne de commande : la commande à lancer puis relancer, aucun bouton", () => {
    const view = updateRequiredView(required({ launchMode: "cli" }))!;
    expect(view.updateButton).toBeNull();
    expect(view.manual).toMatchObject({
      command: "git pull && pnpm install",
      restartCommand: "pnpm dev",
    });
    expect(MANUAL_UPDATE_COMMAND).toBe("git pull && pnpm install");
    expect(RESTART_COMMAND).toBe("pnpm dev");
  });

  it("mode de lancement inconnu : le bouton et la commande", () => {
    const view = updateRequiredView(required({ launchMode: null }))!;
    expect(view.updateButton).not.toBeNull();
    expect(view.manual).not.toBeNull();
  });

  it("application de bureau sans session de maintenance : la commande (pas de bouton)", () => {
    const view = updateRequiredView(required({ maintenance: false }))!;
    expect(view.updateButton).toBeNull();
    expect(view.manual).not.toBeNull();
  });

  it("session de maintenance expirée : phrase claire, bouton retiré, commande proposée", () => {
    const view = updateRequiredView(required({ maintenance: false }))!;
    expect(view.progress).toBe(
      "Rechargez la page pour réessayer, ou utilisez la commande ci-dessous.",
    );
  });

  it("explique la cause : protocole ou version imposée", () => {
    const protocol = updateRequiredView(required())!.message;
    const security = updateRequiredView(
      required({ updateCause: "security_minimum", outdated: null, negotiatedProtocolVersion: 13 }),
    )!.message;
    expect(protocol).not.toBe(security);
    expect(security).toContain("sécurité");
  });

  it("progression : recherche, téléchargement, redémarrage ; le bouton est désactivé", () => {
    const at = (update: BridgeState["update"]) => updateRequiredView(required({ update }))!;
    expect(at({ phase: "requesting", requestId: "r" }).progress).toBe(
      "Recherche de la mise à jour…",
    );
    expect(at({ phase: "checking", requestId: "r" }).progress).toBe("Recherche de la mise à jour…");
    expect(at({ phase: "downloading", requestId: "r", percent: 40 }).progress).toBe(
      "Téléchargement : 40 %",
    );
    const installing = at({ phase: "installing", requestId: "r", version: "1.2.0" });
    expect(installing.progress).toBe("Redémarrage…");
    expect(installing.updateButton?.disabled).toBe(true);
  });

  it("redémarrage en cours (connexion perdue puis reprise) : « Redémarrage… » sans bouton", () => {
    const view = updateRequiredView({
      ...INITIAL_BRIDGE_STATE,
      status: "disconnected",
      update: { phase: "installing", requestId: "r" },
    })!;
    expect(view.progress).toBe("Redémarrage…");
    expect(view.updateButton).toBeNull();
    expect(view.manual).toBeNull();
  });

  it("agents au travail : demande de confirmation avec leur nombre", () => {
    const view = updateRequiredView(
      required({ update: { phase: "busy", requestId: "r", runningAgents: 3 } }),
    )!;
    expect(view.confirmation).toEqual({
      message: "3 agents travaillent, ils seront interrompus.",
      confirmLabel: "Mettre à jour quand même",
    });
    expect(view.updateButton?.disabled).toBe(false);
  });

  it("un seul agent : singulier", () => {
    const view = updateRequiredView(
      required({ update: { phase: "busy", requestId: "r", runningAgents: 1 } }),
    )!;
    expect(view.confirmation?.message).toBe("1 agent travaille, il sera interrompu.");
  });

  it.each([["unsupported"], ["failed"], ["up_to_date"]] as const)(
    "%s : un message et la commande à lancer",
    (phase) => {
      const view = updateRequiredView(required({ update: { phase, requestId: "r" } }))!;
      expect(view.progress).not.toBeNull();
      expect(view.manual?.command).toBe("git pull && pnpm install");
    },
  );
});
