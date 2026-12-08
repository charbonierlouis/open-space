import { DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { INITIAL_BRIDGE_STATE } from "../domain/connection-state";
import { ADVANCED_TEXT, diagnosticLines, portError } from "./advanced-connection-view";

describe("réglages avancés de la connexion", () => {
  it("les mots techniques sont tolérés ici : port et code enregistré", () => {
    expect(ADVANCED_TEXT.title).toBe("Réglages avancés");
    expect(ADVANCED_TEXT.portLabel).toBe("Port de l'assistant");
    expect(ADVANCED_TEXT.forget).toBe("Oublier le code enregistré");
  });

  it("l'aide rappelle que le code n'est gardé que dans l'onglet", () => {
    expect(ADVANCED_TEXT.codeHelp).toContain("cet onglet");
    expect(ADVANCED_TEXT.codeHelp).toContain("chaque nouvel onglet");
    expect(ADVANCED_TEXT.codeHelp).toContain("stockage de l'onglet est indisponible");
    expect(ADVANCED_TEXT.codeHelp).toContain("rechargement");
  });

  it("le port par défaut est celui du protocole", () => {
    expect(ADVANCED_TEXT.portHelp).toContain(String(DEFAULT_BRIDGE_PORT));
  });

  it("portError : vide ou valide n'est pas une erreur, le reste oui", () => {
    expect(portError("")).toBeNull();
    expect(portError("4317")).toBeNull();
    expect(portError("0")).toBe("Port invalide (1 à 65535).");
    expect(portError("70000")).toBe("Port invalide (1 à 65535).");
    expect(portError("12.5")).toBe("Port invalide (1 à 65535).");
  });
});

const APP_RANGE = { min: 12, max: 13 };

describe("diagnostic de la liaison", () => {
  const base = INITIAL_BRIDGE_STATE;

  it("relié : version de l'assistant et dernier signe de vie en langage simple", () => {
    const lines = diagnosticLines(
      { ...base, status: "connected", bridgeVersion: "1.2.3", lastHeartbeat: 7_000 },
      10_000,
      APP_RANGE,
    );
    expect(lines).toEqual(["Version de l'assistant : 1.2.3", "Dernier signe de vie : il y a 3 s"]);
  });

  it("versions différentes : les deux versions du protocole", () => {
    const lines = diagnosticLines(
      { ...base, status: "rejected", rejection: "protocol_mismatch", bridgeProtocolVersion: 2 },
      0,
      { min: 5, max: 6 },
    );
    expect(lines).toEqual(["Versions du protocole : assistant 2, application 5 à 6"]);
  });

  it("refus enrichi : la plage de l'assistant et le côté à mettre à jour", () => {
    const lines = diagnosticLines(
      {
        ...base,
        status: "update_required",
        rejection: "protocol_mismatch",
        bridgeProtocolVersion: 11,
        bridgeMinProtocolVersion: 10,
        outdated: "bridge",
      },
      0,
      APP_RANGE,
    );
    expect(lines).toEqual([
      "Versions du protocole : assistant 10 à 11, application 12 à 13",
      "À mettre à jour : l'assistant",
    ]);
  });

  it("site trop ancien : le côté à mettre à jour est l'application", () => {
    const lines = diagnosticLines(
      {
        ...base,
        status: "rejected",
        rejection: "protocol_mismatch",
        bridgeProtocolVersion: 20,
        outdated: "app",
      },
      0,
      APP_RANGE,
    );
    expect(lines).toContain("À mettre à jour : cette page (rechargez-la)");
  });

  it("relié : version du protocole utilisée et mode de lancement", () => {
    const lines = diagnosticLines(
      { ...base, status: "connected", negotiatedProtocolVersion: 12, launchMode: "desktop" },
      0,
      APP_RANGE,
    );
    expect(lines).toEqual([
      "Version du protocole utilisée : 12",
      "Mode de lancement : application de bureau",
    ]);
    expect(
      diagnosticLines({ ...base, status: "connected", launchMode: "cli" }, 0, APP_RANGE),
    ).toEqual(["Mode de lancement : ligne de commande"]);
  });

  it("rien à diagnostiquer au repos", () => {
    expect(diagnosticLines(base, 0, APP_RANGE)).toEqual([]);
  });

  it("âge du signe de vie : à l'instant, secondes, minutes", () => {
    const at = (ms: number) =>
      diagnosticLines({ ...base, status: "connected", lastHeartbeat: 0 }, ms, APP_RANGE)[0];
    expect(at(400)).toBe("Dernier signe de vie : à l'instant");
    expect(at(59_000)).toBe("Dernier signe de vie : il y a 59 s");
    expect(at(120_000)).toBe("Dernier signe de vie : il y a 2 min");
  });

  it("aucun mot technique hors réglages avancés n'est requis, mais pas de « heartbeat »", () => {
    const lines = diagnosticLines(
      { ...base, status: "connected", bridgeVersion: "1", lastHeartbeat: 0 },
      5_000,
      APP_RANGE,
    );
    for (const line of lines) expect(line).not.toMatch(/heartbeat|battement/i);
  });
});
