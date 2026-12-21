import { describe, expect, it } from "vitest";
import {
  blockedView,
  REASON_LIMIT,
  retryFailure,
  retrySuccess,
  stopConfirmation,
  stopFailure,
  stopSuccess,
  truncateReason,
} from "./routine-blocked-view";

const blocked = {
  stepName: "Revue de code",
  pauseMessage: "Le test de build a échoué (exit 1)",
  runId: "run-1",
  taskId: "task-1",
};

describe("truncateReason : couper un motif trop long proprement", () => {
  it("laisse un motif court tel quel, espaces nettoyés", () => {
    expect(truncateReason("  échec\n du   build ")).toBe("échec du build");
  });

  it("coupe à la fin d'un mot avec des points de suspension", () => {
    const long = "mot ".repeat(100);
    const cut = truncateReason(long);
    expect(cut.endsWith("mot…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(REASON_LIMIT + 1);
  });

  it("coupe net un mot unique interminable plutôt que de tout perdre", () => {
    const cut = truncateReason("x".repeat(500));
    expect(cut).toBe(`${"x".repeat(REASON_LIMIT)}…`);
  });
});

describe("blockedView : l'état « Bloquée » d'une routine", () => {
  it("ne dit rien quand le workflow n'est pas en pause", () => {
    expect(blockedView(null, "Livraison")).toBeNull();
  });

  it("nomme l'étape, donne le motif et la conséquence sur les échéances", () => {
    expect(blockedView(blocked, "Livraison nocturne")).toMatchObject({
      badge: "⏸ Bloquée",
      stepLine: "Étape « Revue de code » en échec.",
      reasonLine: "Motif : « Le test de build a échoué (exit 1) »",
      fullReason: null,
      hint: "Les prochaines échéances sont sautées tant que le workflow n'est pas relancé ou arrêté.",
      taskId: "task-1",
    });
  });

  it("les boutons portent le nom de la routine pour un lecteur d'écran", () => {
    expect(blockedView(blocked, "Livraison nocturne")?.labels).toEqual({
      retry: "Relancer l'étape de « Livraison nocturne »",
      stop: "Arrêter le workflow de « Livraison nocturne »",
    });
  });

  it("un motif long est coupé dans la carte et reste lisible en entier (« Voir tout »)", () => {
    const message = `${"La trace d'erreur continue ".repeat(20)}fin`;
    const view = blockedView({ ...blocked, pauseMessage: message }, "R");
    expect(view?.reasonLine?.endsWith("… »")).toBe(true);
    expect(view?.reasonLine?.length).toBeLessThan(message.length);
    expect(view?.fullReason).toBe(message);
  });

  it("sans motif fourni, n'invente rien", () => {
    expect(blockedView({ ...blocked, pauseMessage: null }, "R")).toMatchObject({
      reasonLine: null,
      fullReason: null,
    });
    expect(blockedView({ ...blocked, pauseMessage: "   " }, "R")?.reasonLine).toBeNull();
  });
});

describe("confirmation et messages des actions", () => {
  it("l'arrêt annonce la prochaine échéance quand il y en a une", () => {
    const confirmation = stopConfirmation("Livraison nocturne", "demain à 2:00");
    expect(confirmation.title).toBe("Arrêter le workflow « Livraison nocturne » ?");
    expect(confirmation.body).toContain("abandonnée");
    expect(confirmation.body).toContain("à la prochaine échéance : demain à 2:00.");
  });

  it("l'arrêt le dit franchement quand la routine n'a plus d'échéance", () => {
    expect(stopConfirmation("R", null).body).toContain("aucune échéance n'est prévue");
  });

  it("succès et erreurs disent ce qui s'est passé", () => {
    expect(retrySuccess("Revue de code")).toBe("Étape « Revue de code » relancée.");
    expect(stopSuccess("R")).toBe(
      "Workflow « R » arrêté. La routine repartira à la prochaine échéance.",
    );
    expect(retryFailure("agent indisponible")).toBe(
      "La relance n'a pas abouti : agent indisponible",
    );
    expect(stopFailure("session en cours")).toBe("L'arrêt n'a pas abouti : session en cours");
  });
});
