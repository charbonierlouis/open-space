import { describe, expect, it } from "vitest";
import type { ConsentAnswer, ConsentPrompt } from "../application/ports/consent-presenter";
import { CONSENT_CHANNELS } from "./consent-channels";
import {
  CLICK_GUARD_MS,
  CONSENT_CSP,
  ElectronConsentWindow,
  type ConsentWindowLike,
  type ConsentWindowOptions,
  type IpcMainLike,
} from "./electron-consent-window";

const SECRET = "SUPER-SECRET-VALUE-123";

const keyPrompt: ConsentPrompt = {
  title: "Demande de liaison de l'outil « Slack »",
  lines: ["  Origine : http://localhost:3000", "  Adresse (http) : https://mcp.example.com/slack"],
  warnings: ["Les appels seront envoyés à cette adresse exacte."],
  collects: "access_key",
};
const envPrompt: ConsentPrompt = { ...keyPrompt, collects: "environment" };
const nonePrompt: ConsentPrompt = {
  title: "Demande de liaison de l'outil « Acme »",
  lines: ["  Dossier du plugin : /home/ada/plugins/acme"],
  warnings: ["Un plugin peut contenir des hooks."],
  collects: "none",
  question: "Relier cet outil ?",
};

class FakeWebContents {
  readonly listeners = new Map<string, Array<(...args: never[]) => void>>();
  openHandler: (() => { action: string }) | undefined;
  permissionHandler:
    | ((webContents: unknown, permission: string, callback: (granted: boolean) => void) => void)
    | undefined;
  permissionCheck: (() => boolean) | undefined;
  readonly session = {
    setPermissionRequestHandler: (handler: NonNullable<FakeWebContents["permissionHandler"]>) =>
      void (this.permissionHandler = handler),
    setPermissionCheckHandler: (handler: () => boolean) => void (this.permissionCheck = handler),
  };
  on(event: string, listener: (...args: never[]) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }
  setWindowOpenHandler(handler: () => { action: string }): void {
    this.openHandler = handler;
  }
  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? [])
      (listener as (...a: unknown[]) => void)(...args);
  }
}

class FakeWindow implements ConsentWindowLike {
  readonly webContents = new FakeWebContents();
  readonly loaded: string[] = [];
  shown = false;
  focused = false;
  destroyed = false;
  private readonly once_ = new Map<string, () => void>();
  private readonly on_ = new Map<string, () => void>();
  /** L'utilisateur donne le focus à la fenêtre. */
  focusGained(): void {
    this.on_.get("focus")?.();
  }
  async loadFile(file: string): Promise<void> {
    this.loaded.push(file);
  }
  once(event: "ready-to-show", listener: () => void): void {
    this.once_.set(event, listener);
  }
  on(event: "closed" | "focus", listener: () => void): void {
    this.on_.set(event, listener);
  }
  show(): void {
    this.shown = true;
  }
  focus(): void {
    this.focused = true;
  }
  destroy(): void {
    this.destroyed = true;
  }
  isDestroyed(): boolean {
    return this.destroyed;
  }
  ready(): void {
    this.once_.get("ready-to-show")?.();
  }
  /** L'utilisateur ferme la fenêtre (croix, Alt+F4). */
  userCloses(): void {
    this.destroyed = true;
    this.on_.get("closed")?.();
  }
}

class FakeIpc implements IpcMainLike {
  readonly handlers = new Map<
    string,
    (event: { sender: unknown }, ...args: unknown[]) => unknown
  >();
  readonly listeners = new Map<string, (event: { sender: unknown }) => void>();
  handle(channel: string, listener: (event: { sender: unknown }, ...args: unknown[]) => unknown) {
    this.handlers.set(channel, listener);
  }
  removeHandler(channel: string): void {
    this.handlers.delete(channel);
  }
  on(channel: string, listener: (event: { sender: unknown }) => void): void {
    this.listeners.set(channel, listener);
  }
  removeListener(channel: string): void {
    this.listeners.delete(channel);
  }
  invoke(channel: string, sender: unknown, ...args: unknown[]): unknown {
    const handler = this.handlers.get(channel);
    if (!handler) throw new Error(`pas de gestionnaire ${channel}`);
    return handler({ sender }, ...args);
  }
  send(channel: string, sender: unknown): void {
    this.listeners.get(channel)?.({ sender });
  }
}

function setup() {
  const windows: FakeWindow[] = [];
  const created: ConsentWindowOptions[] = [];
  const ipc = new FakeIpc();
  let activations = 0;
  let clock = 1_000;
  const consent = new ElectronConsentWindow({
    now: () => clock,
    createWindow: (options) => {
      created.push(options);
      const window = new FakeWindow();
      windows.push(window);
      return window;
    },
    ipc,
    htmlPath: "/app/assets/consent/consent.html",
    preloadPath: "/app/dist/consent-preload.cjs",
    activate: () => void (activations += 1),
  });
  /** `shown: false` : la fenêtre n'est pas encore affichée (pas de « ready-to-show »). */
  const open = (
    prompt: ConsentPrompt,
    signal = new AbortController().signal,
    { shown = true } = {},
  ) => {
    const result = consent.present(prompt, signal);
    const window = windows.at(-1)!;
    if (shown) {
      window.ready();
      clock += CLICK_GUARD_MS;
    }
    return { result, window, sender: window.webContents };
  };
  const advance = (ms: number) => void (clock += ms);
  return { consent, windows, created, ipc, activations: () => activations, open, advance };
}

const submit = (ipc: FakeIpc, sender: unknown, input: unknown) =>
  ipc.invoke(CONSENT_CHANNELS.submit, sender, input);

describe("ElectronConsentWindow : fenêtre dédiée et durcie", () => {
  it("n'active ni l'intégration de Node ni le contexte partagé : sandbox, isolation, préchargement minimal", () => {
    const { open, created } = setup();
    open(keyPrompt);
    const prefs = created[0]!.webPreferences;
    expect(prefs.sandbox).toBe(true);
    expect(prefs.contextIsolation).toBe(true);
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.preload).toBe("/app/dist/consent-preload.cjs");
    expect(prefs.webviewTag).toBe(false);
    expect(prefs.devTools).toBe(false);
    // La sécurité web reste celle par défaut : jamais désactivée.
    expect(prefs).not.toHaveProperty("webSecurity");
    expect(prefs).not.toHaveProperty("allowRunningInsecureContent");
    // Session éphémère dédiée (jamais celle de l'application ni un stockage persistant).
    expect(prefs.partition).toBe("open-space-consent");
  });

  it("n'est ni redimensionnable, ni plein écran, et reste au-dessus pour ne pas passer inaperçue", () => {
    const { open, created } = setup();
    open(keyPrompt);
    expect(created[0]).toMatchObject({
      show: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
    });
  });

  it("charge la page locale, puis l'affiche au premier plan quand elle est prête", async () => {
    const { open, activations } = setup();
    const { window } = open(keyPrompt, undefined, { shown: false });
    expect(activations()).toBe(1);
    await Promise.resolve();
    expect(window.loaded).toEqual(["/app/assets/consent/consent.html"]);
    expect(window.shown).toBe(false);
    window.ready();
    expect(window.shown).toBe(true);
    expect(window.focused).toBe(true);
  });

  it("la politique de sécurité de contenu est stricte", () => {
    expect(CONSENT_CSP).toContain("default-src 'none'");
    expect(CONSENT_CSP).toContain("script-src 'self'");
    expect(CONSENT_CSP).toContain("style-src 'self'");
    expect(CONSENT_CSP).not.toContain("unsafe");
  });

  it("refuse toute navigation, toute ouverture de fenêtre et toute permission", () => {
    const { open } = setup();
    const { sender } = open(keyPrompt);
    let prevented = 0;
    sender.emit("will-navigate", { preventDefault: () => void (prevented += 1) });
    sender.emit("will-attach-webview", { preventDefault: () => void (prevented += 1) });
    expect(prevented).toBe(2);
    expect(sender.openHandler?.()).toEqual({ action: "deny" });
    const granted: boolean[] = [];
    sender.permissionHandler?.(sender, "media", (g) => granted.push(g));
    expect(granted).toEqual([false]);
  });

  it("donne à la page le texte de la demande (rien d'autre) et la limite de variables", () => {
    const { open, ipc } = setup();
    const { sender } = open(envPrompt);
    expect(ipc.invoke(CONSENT_CHANNELS.load, sender)).toEqual({
      title: envPrompt.title,
      lines: envPrompt.lines,
      warnings: envPrompt.warnings,
      collects: "environment",
      maxVariables: 10,
    });
  });

  it("transmet à la page l'indication « clé déjà rangée » (#148)", () => {
    const { open, ipc } = setup();
    const { sender } = open({ ...keyPrompt, storedCredential: true });
    expect(ipc.invoke(CONSENT_CHANNELS.load, sender)).toMatchObject({ storedCredential: true });
  });

  it("clé rangée : « - » dans le champ de clé = suppression de la clé rangée (#148)", async () => {
    const { open, ipc } = setup();
    const { sender, result } = open({ ...keyPrompt, storedCredential: true });
    expect(submit(ipc, sender, { header: "", key: " - " })).toEqual({ ok: true });
    expect(await result).toEqual({ approved: true, clearCredential: true });
  });

  it("variables rangées : « - » comme seul nom = suppression de la clé rangée (#148)", async () => {
    const { open, ipc } = setup();
    const { sender, result } = open({ ...envPrompt, storedCredential: true });
    expect(submit(ipc, sender, { variables: [["-", ""]] })).toEqual({ ok: true });
    expect(await result).toEqual({ approved: true, clearCredential: true });
  });

  it("sans clé rangée : « - » est une clé ordinaire", async () => {
    const { open, ipc } = setup();
    const { sender, result } = open(keyPrompt);
    expect(submit(ipc, sender, { header: "", key: "-" })).toEqual({ ok: true });
    expect(await result).toEqual({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer -" } },
    });
  });

  it("ne répond pas à une page qui n'est pas la fenêtre d'accord", async () => {
    const { open, ipc } = setup();
    const { result } = open(keyPrompt);
    const stranger = {};
    expect(ipc.invoke(CONSENT_CHANNELS.load, stranger)).toBeNull();
    expect(submit(ipc, stranger, { header: "", key: SECRET })).toEqual({ ok: false });
    ipc.send(CONSENT_CHANNELS.cancel, stranger);
    let settled = false;
    void result.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
  });

  describe("clics anticipés (comme les 300 ms ignorées du terminal)", () => {
    const click = (ipc: FakeIpc, sender: unknown) =>
      submit(ipc, sender, { header: "", key: SECRET });

    it("rejette « Autoriser » reçu avant l'affichage de la fenêtre", async () => {
      const { open, ipc } = setup();
      const { sender } = open(keyPrompt, undefined, { shown: false });
      expect(click(ipc, sender)).toMatchObject({ ok: false });
    });

    it("rejette « Autoriser » reçu moins de 700 ms après l'affichage, sans compter une saisie invalide", async () => {
      const { open, ipc, windows, advance } = setup();
      const { result, sender } = open(keyPrompt, undefined, { shown: false });
      windows[0]!.ready();
      advance(CLICK_GUARD_MS - 1);
      for (let i = 0; i < 5; i += 1) expect(click(ipc, sender)).toMatchObject({ ok: false });
      advance(1);
      expect(click(ipc, sender)).toEqual({ ok: true });
      await expect(result).resolves.toMatchObject({ approved: true });
    });

    it("rejette « Autoriser » moins de 700 ms après chaque retour du focus", () => {
      const { open, ipc, windows, advance } = setup();
      const { sender } = open(keyPrompt);
      windows[0]!.focusGained();
      advance(CLICK_GUARD_MS - 1);
      expect(click(ipc, sender)).toMatchObject({ ok: false });
      advance(1);
      expect(click(ipc, sender)).toEqual({ ok: true });
    });

    it("« Refuser » n'est jamais retardé", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(keyPrompt, undefined, { shown: false });
      ipc.send(CONSENT_CHANNELS.cancel, sender);
      await expect(result).resolves.toEqual({ approved: false });
    });
  });

  describe("durcissement complémentaire", () => {
    it("refuse aussi les vérifications de permission", () => {
      const { open } = setup();
      const { sender } = open(keyPrompt);
      expect(sender.permissionCheck?.()).toBe(false);
    });

    it("le processus de rendu qui disparaît vaut refus", async () => {
      const { open } = setup();
      const { result, window, sender } = open(keyPrompt);
      sender.emit("render-process-gone");
      await expect(result).resolves.toEqual({ approved: false });
      expect(window.destroyed).toBe(true);
    });
  });

  describe("clé d'accès", () => {
    it("« Autoriser » avec une clé : en-tête Authorization Bearer, fenêtre fermée", async () => {
      const { open, ipc } = setup();
      const { result, window, sender } = open(keyPrompt);
      expect(submit(ipc, sender, { header: "", key: SECRET })).toEqual({ ok: true });
      await expect(result).resolves.toEqual({
        approved: true,
        credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
      } satisfies ConsentAnswer);
      expect(window.destroyed).toBe(true);
    });

    it("accepte un autre nom d'en-tête", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(keyPrompt);
      submit(ipc, sender, { header: "X-Api-Key", key: SECRET });
      await expect(result).resolves.toEqual({
        approved: true,
        credential: { kind: "headers", headers: { "X-Api-Key": SECRET } },
      });
    });

    it("clé vide : accord sans clé", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(keyPrompt);
      expect(submit(ipc, sender, { header: "", key: "  " })).toEqual({ ok: true });
      await expect(result).resolves.toEqual({ approved: true });
    });

    it("saisie invalide : la fenêtre reste ouverte, le message ne reprend jamais la saisie", async () => {
      const { open, ipc } = setup();
      const { result, window, sender } = open(keyPrompt);
      const reply = submit(ipc, sender, { header: "X Bad", key: SECRET }) as {
        ok: boolean;
        message: string;
      };
      expect(reply.ok).toBe(false);
      expect(reply.message.length).toBeGreaterThan(0);
      expect(reply.message).not.toContain(SECRET);
      expect(window.destroyed).toBe(false);
      submit(ipc, sender, { header: "", key: SECRET });
      await expect(result).resolves.toMatchObject({ approved: true });
    });

    it("trois saisies invalides : demande abandonnée (refus), fenêtre fermée", async () => {
      const { open, ipc } = setup();
      const { result, window, sender } = open(keyPrompt);
      for (let i = 0; i < 2; i += 1) {
        expect(submit(ipc, sender, { header: "X Bad", key: SECRET })).toMatchObject({ ok: false });
      }
      expect(window.destroyed).toBe(false);
      expect(submit(ipc, sender, { header: "X Bad", key: SECRET })).toMatchObject({ ok: false });
      await expect(result).resolves.toEqual({ approved: false });
      expect(window.destroyed).toBe(true);
    });

    it("une clé avec un caractère de contrôle est refusée", () => {
      const { open, ipc } = setup();
      const { sender } = open(keyPrompt);
      expect(submit(ipc, sender, { header: "", key: "a\nb" })).toMatchObject({ ok: false });
    });
  });

  describe("sans saisie (plugin, navigateur)", () => {
    it("« Autoriser » vaut accord sans clé, fenêtre fermée", async () => {
      const { open, ipc } = setup();
      const { result, window, sender } = open(nonePrompt);
      expect(submit(ipc, sender, {})).toEqual({ ok: true });
      await expect(result).resolves.toEqual({ approved: true });
      expect(window.destroyed).toBe(true);
    });

    it("une saisie glissée par la page est refusée", () => {
      const { open, ipc } = setup();
      const { sender } = open(nonePrompt);
      expect(submit(ipc, sender, { header: "", key: SECRET })).toMatchObject({ ok: false });
      expect(submit(ipc, sender, undefined)).toMatchObject({ ok: false });
    });

    it("donne à la page la question de la demande", () => {
      const { open, ipc } = setup();
      const { sender } = open(nonePrompt);
      expect(ipc.invoke(CONSENT_CHANNELS.load, sender)).toMatchObject({
        collects: "none",
        question: "Relier cet outil ?",
      });
    });

    it("« Refuser » refuse", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(nonePrompt);
      ipc.send(CONSENT_CHANNELS.cancel, sender);
      await expect(result).resolves.toEqual({ approved: false });
    });
  });

  describe("variables d'environnement", () => {
    it("« Autoriser » avec des variables : identifiant d'environnement", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(envPrompt);
      submit(ipc, sender, {
        variables: [
          ["GITHUB_TOKEN", SECRET],
          ["", ""],
          ["OTHER", "v"],
        ],
      });
      await expect(result).resolves.toEqual({
        approved: true,
        credential: { kind: "env", env: { GITHUB_TOKEN: SECRET, OTHER: "v" } },
      });
    });

    it("aucune variable : accord sans clé", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(envPrompt);
      expect(submit(ipc, sender, { variables: [["", ""]] })).toEqual({ ok: true });
      await expect(result).resolves.toEqual({ approved: true });
    });

    it("un nom invalide est refusé sans reprendre la saisie", () => {
      const { open, ipc } = setup();
      const { sender } = open(envPrompt);
      const reply = submit(ipc, sender, { variables: [["1BAD", SECRET]] }) as { message: string };
      expect(reply).toMatchObject({ ok: false });
      expect(reply.message).not.toContain(SECRET);
    });

    it("deux variables du même nom : message « nom en double », jamais d'écrasement", () => {
      const { open, ipc } = setup();
      const { sender, window } = open(envPrompt);
      const reply = submit(ipc, sender, {
        variables: [
          ["TOKEN", "a"],
          [" TOKEN ", SECRET],
        ],
      }) as { ok: boolean; message: string };
      expect(reply.ok).toBe(false);
      expect(reply.message).toMatch(/en double/i);
      expect(reply.message).not.toContain(SECRET);
      expect(window.destroyed).toBe(false);
    });

    it("au plus 10 variables", () => {
      const { open, ipc } = setup();
      const { sender } = open(envPrompt);
      const variables = Array.from({ length: 11 }, (_, i) => [`V${i}`, "x"]);
      expect(submit(ipc, sender, { variables })).toMatchObject({ ok: false });
    });

    it("dix variables passent", async () => {
      const { open, ipc } = setup();
      const { result, sender } = open(envPrompt);
      const variables = Array.from({ length: 10 }, (_, i) => [`V${i}`, "x"]);
      submit(ipc, sender, { variables });
      await expect(result).resolves.toMatchObject({ approved: true });
    });
  });

  it.each([
    ["des variables pour une clé d'accès", keyPrompt, { variables: [["A", "b"]] }],
    ["une clé pour des variables", envPrompt, { header: "", key: SECRET }],
    ["une forme inconnue", keyPrompt, { header: 1, key: {} }],
    ["rien", keyPrompt, undefined],
    ["une clé démesurée", keyPrompt, { header: "", key: "x".repeat(20_000) }],
    ["un champ en trop", keyPrompt, { header: "", key: "k", extra: 1 }],
  ])("refuse la saisie : %s", (_name, prompt, input) => {
    const { open, ipc } = setup();
    const { sender } = open(prompt);
    expect(submit(ipc, sender, input)).toMatchObject({ ok: false });
  });

  describe("refus par défaut", () => {
    it("le bouton « Refuser » (cancel) refuse et ferme", async () => {
      const { open, ipc } = setup();
      const { result, window, sender } = open(keyPrompt);
      ipc.send(CONSENT_CHANNELS.cancel, sender);
      await expect(result).resolves.toEqual({ approved: false });
      expect(window.destroyed).toBe(true);
    });

    it("Échap refuse ; une autre touche ou un relâchement n'ont aucun effet", async () => {
      const { open } = setup();
      const { result, sender } = open(keyPrompt);
      let prevented = 0;
      const event = { preventDefault: () => void (prevented += 1) };
      sender.emit("before-input-event", event, { type: "keyDown", key: "Enter" });
      sender.emit("before-input-event", event, { type: "keyUp", key: "Escape" });
      let settled = false;
      void result.then(() => (settled = true));
      await Promise.resolve();
      expect(settled).toBe(false);
      sender.emit("before-input-event", event, { type: "keyDown", key: "Escape" });
      await expect(result).resolves.toEqual({ approved: false });
    });

    it("fermer la fenêtre vaut refus", async () => {
      const { open } = setup();
      const { result, window } = open(keyPrompt);
      window.userCloses();
      await expect(result).resolves.toEqual({ approved: false });
    });

    it("l'annulation (délai dépassé, arrêt) ferme la fenêtre : refus", async () => {
      const { open } = setup();
      const controller = new AbortController();
      const { result, window } = open(keyPrompt, controller.signal);
      controller.abort();
      await expect(result).resolves.toEqual({ approved: false });
      expect(window.destroyed).toBe(true);
    });

    it("un signal déjà interrompu n'ouvre aucune fenêtre", async () => {
      const { consent, windows } = setup();
      const controller = new AbortController();
      controller.abort();
      await expect(consent.present(keyPrompt, controller.signal)).resolves.toEqual({
        approved: false,
      });
      expect(windows).toHaveLength(0);
    });

    it("si la page ne peut pas être chargée : la fenêtre est détruite et l'erreur remonte", async () => {
      const windows: FakeWindow[] = [];
      const consent = new ElectronConsentWindow({
        createWindow: () => {
          const window = new FakeWindow();
          window.loadFile = () => Promise.reject(new Error("introuvable"));
          windows.push(window);
          return window;
        },
        ipc: new FakeIpc(),
        htmlPath: "x",
        preloadPath: "y",
        activate: () => {},
      });
      await expect(consent.present(keyPrompt, new AbortController().signal)).rejects.toThrow(
        "introuvable",
      );
      expect(windows[0]!.destroyed).toBe(true);
    });
  });

  it("une réponse unique : une saisie tardive est ignorée et les canaux sont libérés", async () => {
    const { open, ipc } = setup();
    const { result, sender } = open(keyPrompt);
    ipc.send(CONSENT_CHANNELS.cancel, sender);
    await result;
    expect(ipc.handlers.size).toBe(0);
    expect(ipc.listeners.size).toBe(0);
  });

  it("enchaîne deux demandes sans mélanger leurs réponses", async () => {
    const { open, ipc } = setup();
    const first = open(keyPrompt);
    ipc.send(CONSENT_CHANNELS.cancel, first.sender);
    await expect(first.result).resolves.toEqual({ approved: false });
    const second = open(envPrompt);
    submit(ipc, second.sender, { variables: [["TOKEN", SECRET]] });
    await expect(second.result).resolves.toEqual({
      approved: true,
      credential: { kind: "env", env: { TOKEN: SECRET } },
    });
  });
});

describe("ElectronConsentWindow : client OAuth préenregistré (#286)", () => {
  const clientPrompt: ConsentPrompt = {
    title: "Client OAuth requis pour mcp.example",
    lines: ["  Adresse de retour à déclarer : http://127.0.0.1:38417/oauth/callback"],
    warnings: [],
    collects: "oauth_client",
    question: "Saisir l'identifiant client ?",
  };

  it("donne à la page la demande (collects oauth_client)", () => {
    const { open, ipc } = setup();
    const { sender } = open(clientPrompt);
    expect(ipc.invoke(CONSENT_CHANNELS.load, sender)).toMatchObject({
      collects: "oauth_client",
      lines: clientPrompt.lines,
    });
  });

  it("fenêtre assez haute pour deux champs", () => {
    const { open, created } = setup();
    open(clientPrompt);
    expect(created[0]!.height).toBeGreaterThanOrEqual(480);
  });

  it("identifiant et secret : accord avec oauthClient, fenêtre fermée", async () => {
    const { open, ipc } = setup();
    const { sender, result, window } = open(clientPrompt);
    expect(submit(ipc, sender, { clientId: " mon-client ", clientSecret: SECRET })).toEqual({
      ok: true,
    });
    expect(await result).toEqual({
      approved: true,
      oauthClient: { clientId: "mon-client", clientSecret: SECRET },
    });
    expect(window.destroyed).toBe(true);
  });

  it("secret vide : client public (aucun secret)", async () => {
    const { open, ipc } = setup();
    const { sender, result } = open(clientPrompt);
    submit(ipc, sender, { clientId: "mon-client", clientSecret: "  " });
    expect(await result).toEqual({ approved: true, oauthClient: { clientId: "mon-client" } });
  });

  it("identifiant vide : refusé, la fenêtre reste ouverte, le message ne reprend pas la saisie", () => {
    const { open, ipc, windows } = setup();
    const { sender } = open(clientPrompt);
    const reply = submit(ipc, sender, { clientId: "  ", clientSecret: SECRET }) as {
      ok: boolean;
      message: string;
    };
    expect(reply.ok).toBe(false);
    expect(reply.message).not.toContain(SECRET);
    expect(windows[0]!.destroyed).toBe(false);
  });

  it("trois saisies invalides : demande abandonnée (refus)", async () => {
    const { open, ipc } = setup();
    const { sender, result } = open(clientPrompt);
    for (let i = 0; i < 3; i += 1) submit(ipc, sender, { clientId: "a\nb", clientSecret: SECRET });
    expect(await result).toEqual({ approved: false });
  });

  it("une saisie d'un autre type (clé d'accès) glissée par la page est refusée", () => {
    const { open, ipc } = setup();
    const { sender } = open(clientPrompt);
    expect(submit(ipc, sender, { header: "", key: SECRET })).toMatchObject({ ok: false });
    expect(submit(ipc, sender, { clientId: "a", clientSecret: "b", extra: 1 })).toMatchObject({
      ok: false,
    });
  });

  it("« Refuser » refuse", async () => {
    const { open, ipc } = setup();
    const { sender, result } = open(clientPrompt);
    ipc.send(CONSENT_CHANNELS.cancel, sender);
    expect(await result).toEqual({ approved: false });
  });
});
