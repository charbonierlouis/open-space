import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { err, ok } from "../domain/result";
import {
  agencyAvailability,
  shopScreen,
  attemptHire,
  describeHireFailure,
  JOINED_TOAST_MS,
  joinedTeamMessage,
} from "./recruitment-view";

describe("attemptHire", () => {
  it("renvoie le résultat de la session tel quel", async () => {
    const failure = err({ kind: "unavailable" } as const);
    expect(await attemptHire(() => Promise.resolve(failure))).toBe(failure);
  });

  it("transforme une promesse rejetée en échec « indisponible » (le formulaire ne reste pas bloqué)", async () => {
    expect(await attemptHire(() => Promise.reject(new Error("boum")))).toEqual(
      err({ kind: "unavailable" }),
    );
    expect(await attemptHire(() => Promise.resolve(ok(agentFixture())))).toMatchObject({
      ok: true,
    });
  });
});

describe("describeHireFailure", () => {
  it("affiche le message de l'API tel quel (dont office_full)", () => {
    expect(describeHireFailure({ kind: "rejected", code: "office_full", message: "Plein." })).toBe(
      "Plein.",
    );
  });
  it("explique clairement qu'un profil est déjà embauché et que la liste est à jour", () => {
    const message = describeHireFailure({
      kind: "rejected",
      code: "profile_already_hired",
      message: "Ce profil est déjà embauché dans votre entreprise.",
    });
    expect(message).toMatch(/déjà embauché/);
    expect(message).toMatch(/liste.*à jour/);
  });
  it("explique un échec « indisponible » sans affirmer que rien n'a été fait", () => {
    const message = describeHireFailure({ kind: "unavailable" });
    expect(message).toMatch(/Données indisponibles/);
    expect(message).toMatch(/peut-être/);
  });
  it("explique « données pas prêtes », profil inconnu", () => {
    expect(describeHireFailure({ kind: "not_ready" })).toMatch(/réessayez/);
    expect(describeHireFailure({ kind: "unknown_profile" })).toMatch(/profil/i);
  });
});

describe("agencyAvailability", () => {
  it("est ouverte quand les données sont prêtes", () => {
    expect(agencyAvailability("ready")).toEqual({ enabled: true, message: null });
  });
  it("est désactivée pendant le chargement", () => {
    const view = agencyAvailability("loading");
    expect(view.enabled).toBe(false);
    expect(view.message).toMatch(/chargement/i);
  });
  it("est désactivée avec un message quand l'API est indisponible", () => {
    const view = agencyAvailability("unavailable");
    expect(view.enabled).toBe(false);
    expect(view.message).toMatch(/indisponible/i);
  });
});

describe("bulle « a rejoint l'équipe » (#45)", () => {
  it("annonce le nom final donné par le serveur", () => {
    expect(joinedTeamMessage("Rose (2)")).toBe("Rose (2) a rejoint l'équipe");
  });

  it("disparaît seule après quelques secondes", () => {
    expect(JOINED_TOAST_MS).toBeGreaterThanOrEqual(3000);
    expect(JOINED_TOAST_MS).toBeLessThanOrEqual(10000);
  });
});

describe("shopScreen : étape montée ou message d'indisponibilité (#45)", () => {
  const ready = agencyAvailability("ready");
  const down = agencyAvailability("unavailable");
  it("boutique prête : le contenu", () => {
    expect(shopScreen(ready, { hiring: false, hireError: false })).toBe("content");
  });
  it("base indisponible sans embauche : le message", () => {
    expect(shopScreen(down, { hiring: false, hireError: false })).toBe("unavailable");
  });
  it("embauche en cours : l'étape reste montée", () => {
    expect(shopScreen(down, { hiring: true, hireError: false })).toBe("content");
  });
  it("embauche échouée parce que la base tombe : l'étape reste montée tant qu'elle porte l'erreur", () => {
    expect(shopScreen(down, { hiring: false, hireError: true })).toBe("content");
  });
});
