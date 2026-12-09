import { describe, expect, it } from "vitest";
import { aboutEntries, buildTrayMenu, type AboutInfo, type TrayMenuEntry } from "./tray-menu";
import { DEFAULT_SHELL_SETTINGS, withLaunchAtLogin, withWorkspaceRoot } from "./shell-settings";
import {
  appUpdateReady,
  bridgeFailed,
  bridgeListening,
  claudeApiKeyRejected,
  claudeSessionExpired,
  claudeSignInChecked,
  initialShellState,
  linkedPagesChanged,
  pairingCodeIssued,
  pairingLocked,
} from "./shell-state";

const documents = "/home/ada/Documents";
const about: AboutInfo = {
  appVersion: "1.4.0",
  bridgeVersion: "0.9.2",
  protocolVersion: 13,
  minProtocolVersion: 12,
};
const build = (
  state = initialShellState,
  settings = DEFAULT_SHELL_SETTINGS,
  launchAtLoginSupported = true,
) => buildTrayMenu({ state, settings, documentsDir: documents, launchAtLoginSupported, about });

const labels = (menu: readonly TrayMenuEntry[]) =>
  menu.map((entry) => (entry.kind === "separator" ? "---" : entry.text));
const find = (menu: readonly TrayMenuEntry[], id: string) =>
  menu.find((entry) => "id" in entry && entry.id === id);

describe("menu de l'icône", () => {
  it("propose dans l'ordre : état, ouvrir, racine, démarrage à l'ouverture, journaux, quitter", () => {
    const menu = build(bridgeListening(initialShellState, 4317));
    expect(labels(menu)).toEqual([
      "En attente d'Open Space",
      "---",
      "Ouvrir Open Space",
      "Racine des espaces de travail…",
      "Démarrer à l'ouverture de session",
      "---",
      "Afficher les journaux",
      "À propos d'Open Space",
      "---",
      "Quitter Open Space",
    ]);
  });

  it("la ligne d'état n'est pas cliquable et reflète « relié » (avec le nombre de pages)", () => {
    const linked = linkedPagesChanged(bridgeListening(initialShellState, 4317), 1);
    expect(build(linked)[0]).toEqual({ kind: "label", text: "Relié à Open Space" });
    expect(build(linkedPagesChanged(linked, 2))[0]).toEqual({
      kind: "label",
      text: "Relié à Open Space (2 pages)",
    });
  });

  it("affiche l'erreur du bridge et propose de le redémarrer", () => {
    const menu = build(bridgeFailed(initialShellState, "port occupé"));
    expect(menu[0]).toEqual({ kind: "label", text: "Erreur : port occupé" });
    expect(find(menu, "restartBridge")).toMatchObject({ text: "Redémarrer le bridge" });
  });

  it("tronque un message d'erreur trop long", () => {
    const menu = build(bridgeFailed(initialShellState, "x".repeat(500)));
    const first = menu[0];
    expect(first?.kind === "label" && first.text.length).toBeLessThanOrEqual(90);
    expect(first?.kind === "label" && first.text.endsWith("…")).toBe(true);
  });

  it("authentification Claude refusée : message clair et bouton « Se reconnecter à Claude »", () => {
    const menu = build(claudeSessionExpired(bridgeListening(initialShellState, 4317)));
    expect(menu[0]).toEqual({
      kind: "label",
      text: "Authentification Claude refusée : reconnectez-vous",
    });
    expect(find(menu, "reconnectClaude")).toMatchObject({ text: "Se reconnecter à Claude…" });
  });

  it("n'offre ni reconnexion ni redémarrage quand tout va bien", () => {
    const menu = build(bridgeListening(initialShellState, 4317));
    expect(find(menu, "reconnectClaude")).toBeUndefined();
    expect(find(menu, "restartBridge")).toBeUndefined();
  });

  it("affiche le code d'appairage courant sous l'état", () => {
    const state = pairingCodeIssued(bridgeListening(initialShellState, 4317), {
      code: "ABC123",
      expiresAt: 1,
    });
    expect(labels(build(state)).slice(0, 2)).toEqual([
      "En attente d'Open Space",
      "Code d'appairage : ABC-123",
    ]);
  });

  it("annonce le verrouillage de l'appairage au lieu du code", () => {
    const state = pairingLocked(bridgeListening(initialShellState, 4317), 99);
    expect(labels(build(state))[1]).toBe("Appairage verrouillé : trop d'essais");
  });

  it("pas de code affiché tant que le bridge n'écoute pas", () => {
    const state = pairingCodeIssued(initialShellState, { code: "ABC123", expiresAt: 1 });
    expect(labels(build(state)).join("|")).not.toContain("appairage");
  });

  it("la racine des espaces de travail montre le dossier effectif (Documents par défaut)", () => {
    expect(find(build(), "chooseWorkspaceRoot")).toMatchObject({ detail: documents });
    const chosen = withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os");
    expect(find(build(initialShellState, chosen), "chooseWorkspaceRoot")).toMatchObject({
      detail: "/work/os",
    });
  });

  it("la case de démarrage à l'ouverture de session reflète le réglage", () => {
    const on = withLaunchAtLogin(DEFAULT_SHELL_SETTINGS, true);
    expect(find(build(initialShellState, on), "toggleLaunchAtLogin")).toMatchObject({
      kind: "checkbox",
      checked: true,
    });
    expect(find(build(), "toggleLaunchAtLogin")).toMatchObject({ checked: false });
  });

  it("masque la case de démarrage là où le système ne le permet pas (Linux)", () => {
    expect(
      find(build(initialShellState, DEFAULT_SHELL_SETTINGS, false), "toggleLaunchAtLogin"),
    ).toBe(undefined);
  });
});

describe("menu de l'icône : session Claude (#157)", () => {
  const listening = bridgeListening(initialShellState, 4317);

  it("non connecté : message clair et « Se reconnecter à Claude »", () => {
    const menu = build(claudeSignInChecked(listening, "signed_out"));
    expect(menu[0]).toEqual({
      kind: "label",
      text: "Claude n'est pas connecté sur cet ordinateur",
    });
    expect(find(menu, "reconnectClaude")).toMatchObject({ text: "Se reconnecter à Claude…" });
  });

  it("clé API refusée : message dédié, sans proposer /login", () => {
    const menu = build(claudeApiKeyRejected(listening));
    expect(menu[0]).toEqual({ kind: "label", text: "Clé API Claude refusée : vérifiez-la" });
    expect(find(menu, "reconnectClaude")).toBeUndefined();
  });

  it("session expirée : la reconnexion reste proposée", () => {
    expect(find(build(claudeSessionExpired(listening)), "reconnectClaude")).toBeDefined();
  });
});

describe("menu : mise à jour prête (#81)", () => {
  it("propose de redémarrer pour installer, juste sous l'état", () => {
    const menu = build(appUpdateReady(bridgeListening(initialShellState, 4317), "1.5.0"));
    expect(menu[1]).toEqual({
      kind: "action",
      id: "installUpdate",
      text: "Une mise à jour est prête — redémarrer",
      detail: "Version 1.5.0",
    });
  });

  it("rien à installer : pas d'entrée de mise à jour", () => {
    expect(find(build(bridgeListening(initialShellState, 4317)), "installUpdate")).toBeUndefined();
  });
});

describe("menu : À propos (#81)", () => {
  it("sous-menu avec les versions de l'application, du bridge et du protocole", () => {
    const entry = build().find((e) => e.kind === "submenu");
    expect(entry).toEqual({
      kind: "submenu",
      text: "À propos d'Open Space",
      entries: [
        { kind: "label", text: "Open Space 1.4.0" },
        { kind: "label", text: "Bridge 0.9.2" },
        { kind: "label", text: "Protocole v13 (compatible depuis v12)" },
      ],
    });
  });

  it("une plage réduite à une version n'affiche que celle-ci", () => {
    expect(aboutEntries({ ...about, minProtocolVersion: 13 }).at(-1)).toEqual({
      kind: "label",
      text: "Protocole v13",
    });
  });
});
