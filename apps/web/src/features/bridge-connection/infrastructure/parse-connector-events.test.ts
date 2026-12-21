import { BRIDGE_EVENT_TYPES } from "@open-space/shared/contracts";
import {
  CLAUDE_CONNECTOR_ADD_FAILURE_REASONS,
  CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS,
  CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS,
  MAX_CLAUDE_CONNECTOR_NAME_LENGTH,
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MAX_CLAUDE_CONNECTORS,
  MAX_TOOL_URL_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

type Json = Record<string, unknown>;

const parse = (value: unknown) => parseBridgeEvent(JSON.stringify(value));

const userHttp = (over: Json = {}): Json => ({
  name: "figma",
  scope: "user",
  removable: true,
  transport: "http",
  status: "needs_auth",
  url: "https://mcp.figma.com/mcp",
  ...over,
});
const userStdio = (over: Json = {}): Json => ({
  name: "fichiers",
  scope: "user",
  removable: true,
  transport: "stdio",
  status: "connected",
  program: "npx",
  ...over,
});
const claudeai = (over: Json = {}): Json => ({
  name: "claude.ai Figma",
  scope: "claudeai",
  removable: false,
  transport: "claudeai",
  status: "connected",
  ...over,
});
const managed = (over: Json = {}): Json => ({
  name: "entreprise",
  scope: "managed",
  removable: false,
  transport: "sse",
  status: "failed",
  url: "https://mcp.exemple.fr/sse",
  ...over,
});

const listed = (connectors: unknown[], over: Json = {}): Json => ({
  type: "connectors.listed",
  state: "ok",
  connectors,
  truncated: false,
  ...over,
});

const namesOf = (value: unknown): string[] =>
  ((parse(value) as { connectors: { name: string }[] } | null)?.connectors ?? []).map(
    (connector) => connector.name,
  );

describe("connectors.listed : liste valide (#290)", () => {
  it("les types sont déclarés dans la liste exhaustive des événements", () => {
    for (const type of [
      "connectors.listed",
      "connector.added",
      "connector.add_failed",
      "connector.login_started",
      "connector.login_failed",
      "connector.removed",
      "connector.remove_failed",
    ]) {
      expect(BRIDGE_EVENT_TYPES).toContain(type);
    }
  });

  it("accepte les trois portées et fait l'aller-retour sans rien perdre", () => {
    const event = listed([userHttp(), userStdio(), claudeai(), managed()], { truncated: true });
    expect(parse(event)).toEqual(event);
  });

  it("accepte une liste vide", () => {
    expect(parse(listed([]))).toEqual(listed([]));
  });

  it("accepte l'état indisponible, sans autre champ", () => {
    expect(parse({ type: "connectors.listed", state: "unavailable" })).toEqual({
      type: "connectors.listed",
      state: "unavailable",
    });
    expect(
      parse({ type: "connectors.listed", state: "unavailable", connectors: [userHttp()] }),
    ).toEqual({ type: "connectors.listed", state: "unavailable" });
  });
});

describe("connectors.listed : enveloppe hostile (#290)", () => {
  it.each([
    ["état inconnu", { type: "connectors.listed", state: "partial" }],
    ["sans état", { type: "connectors.listed" }],
    ["connectors absent", { type: "connectors.listed", state: "ok", truncated: false }],
    ["connectors non tableau", listed({} as unknown as unknown[])],
    ["truncated non booléen", listed([], { truncated: "oui" })],
    ["truncated absent", { type: "connectors.listed", state: "ok", connectors: [] }],
  ])("rejette le message entier : %s", (_label, event) => {
    expect(parse(event)).toBeNull();
  });
});

describe("connectors.listed : un connecteur fautif est ignoré, jamais relayé (#290)", () => {
  it.each([
    ["portée inconnue", userHttp({ scope: "project" })],
    ["état inconnu", userHttp({ status: "booting" })],
    ["transport inconnu", userHttp({ transport: "ws" })],
    ["nom vide", userHttp({ name: "" })],
    ["nom non textuel", userHttp({ name: 42 })],
    ["nom trop long", userHttp({ name: "a".repeat(MAX_CLAUDE_CONNECTOR_NAME_LENGTH + 1) })],
    ["nom à caractère de contrôle", userHttp({ name: "fi\u0000gma" })],
    ["nom à marque de direction", userHttp({ name: "fi\u202Egma" })],
    ["nom à espace en tête", userHttp({ name: " figma" })],
    ["removable faux pour user", userHttp({ removable: false })],
    ["removable vrai pour claudeai", claudeai({ removable: true })],
    ["removable vrai pour managed", managed({ removable: true })],
    ["removable non booléen", userHttp({ removable: "true" })],
    ["claudeai avec un autre transport", claudeai({ transport: "http" })],
    ["user avec le transport claudeai", userHttp({ transport: "claudeai" })],
    ["managed avec le transport claudeai", managed({ transport: "claudeai" })],
    ["valeur non objet", "figma"],
    ["null", null],
  ])("écarte : %s", (_label, hostile) => {
    expect(namesOf(listed([hostile, userStdio()]))).toEqual(["fichiers"]);
  });

  it("ne garde que les champs connus (un secret glissé n'est jamais relayé)", () => {
    const message = parse(
      listed([
        userHttp({ headers: { Authorization: "Bearer sk-secret" }, env: { TOKEN: "x" }, extra: 1 }),
      ]),
    );
    expect(JSON.stringify(message)).not.toContain("sk-secret");
    expect(JSON.stringify(message)).not.toContain("extra");
    expect((message as unknown as { connectors: Json[] }).connectors[0]).toEqual(userHttp());
  });

  it("écarte le second connecteur de même nom", () => {
    expect(namesOf(listed([userHttp(), userHttp({ status: "connected" })]))).toEqual(["figma"]);
  });

  it("borne la liste à MAX_CLAUDE_CONNECTORS et signale truncated", () => {
    const many = Array.from({ length: MAX_CLAUDE_CONNECTORS + 5 }, (_, n) =>
      userStdio({ name: `serveur-${n}` }),
    );
    const message = parse(listed(many)) as { connectors: unknown[]; truncated: boolean };
    expect(message.connectors).toHaveLength(MAX_CLAUDE_CONNECTORS);
    expect(message.truncated).toBe(true);
  });

  it("signale truncated quand un connecteur fautif a été écarté", () => {
    const message = parse(listed([userHttp({ scope: "inconnue" }), userStdio()])) as {
      truncated: boolean;
    };
    expect(message.truncated).toBe(true);
  });

  it("garde truncated: false quand tout est valide", () => {
    expect((parse(listed([userStdio()])) as { truncated: boolean }).truncated).toBe(false);
  });
});

describe("connectors.listed : adresse et programme (#290)", () => {
  const first = (event: unknown) =>
    (parse(event) as unknown as { connectors: Json[] }).connectors[0];

  it.each([
    ["adresse trop longue", `https://exemple.fr/${"a".repeat(MAX_TOOL_URL_LENGTH)}`],
    ["adresse illisible", "pas une adresse"],
    ["schéma file:", "file:///C:/secret"],
    ["identifiants dans l'adresse", "https://user:pass@exemple.fr/mcp"],
    ["fragment dans l'adresse", "https://exemple.fr/mcp#access_token=abc"],
    ["paramètre secret", "https://exemple.fr/mcp?api_key=abc"],
    ["adresse non textuelle", 12],
  ])("retire l'adresse sans écarter le connecteur : %s", (_label, url) => {
    const connector = first(listed([userHttp({ url })]));
    expect(connector).toEqual(userHttp({ url: undefined }));
    expect(connector).not.toHaveProperty("url");
  });

  it.each([
    ["chemin absolu", "/usr/bin/npx"],
    ["chemin Windows", "C:\\Outils\\npx.exe"],
    ["avec un argument", "npx -y serveur"],
    ["trop long", "p".repeat(MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH + 1)],
    ["caractère de contrôle", "np\nx"],
    ["marque de direction", "np\u202Ex"],
    ["non textuel", ["npx"]],
  ])("retire le programme sans écarter le connecteur : %s", (_label, program) => {
    const connector = first(listed([userStdio({ program })]));
    expect(connector).toEqual(userStdio({ program: undefined }));
    expect(connector).not.toHaveProperty("program");
  });

  it("n'accepte pas une adresse sur un connecteur stdio ni un programme sur un connecteur distant", () => {
    expect(first(listed([userStdio({ url: "https://exemple.fr/mcp" })]))).not.toHaveProperty("url");
    expect(first(listed([userHttp({ program: "npx" })]))).not.toHaveProperty("program");
  });

  it("un connecteur claudeai ne porte ni adresse ni programme", () => {
    const connector = first(listed([claudeai({ url: "https://claude.ai/x", program: "npx" })]));
    expect(connector).toEqual(claudeai());
  });
});

describe("événements de réponse aux commandes (#290)", () => {
  it("connector.added / connector.removed : requestId et nom valides", () => {
    for (const type of ["connector.added", "connector.removed"]) {
      const event = { type, requestId: "req_1-A", name: "figma" };
      expect(parse(event)).toEqual(event);
    }
  });

  it.each(["connector.added", "connector.removed"])(
    "%s : requestId ou nom invalide rejette le message",
    (type) => {
      expect(parse({ type, requestId: "a b", name: "figma" })).toBeNull();
      expect(parse({ type, requestId: "x".repeat(65), name: "figma" })).toBeNull();
      expect(parse({ type, requestId: 3, name: "figma" })).toBeNull();
      expect(parse({ type, name: "figma" })).toBeNull();
      expect(parse({ type, requestId: "r1", name: "fi\u0000gma" })).toBeNull();
      expect(parse({ type, requestId: "r1" })).toBeNull();
    },
  );

  it.each(CLAUDE_CONNECTOR_ADD_FAILURE_REASONS)(
    "connector.add_failed (%s) passe tel quel",
    (reason) => {
      const event = { type: "connector.add_failed", requestId: "r1", reason };
      expect(parse(event)).toEqual(event);
    },
  );

  it("connector.add_failed : une raison hors union est lue « failed »", () => {
    expect(parse({ type: "connector.add_failed", requestId: "r1", reason: "boom" })).toEqual({
      type: "connector.add_failed",
      requestId: "r1",
      reason: "failed",
    });
    expect(parse({ type: "connector.add_failed", requestId: "r1" })).toEqual({
      type: "connector.add_failed",
      requestId: "r1",
      reason: "failed",
    });
  });

  it("connector.add_failed : sans requestId valide, rejeté ; aucun texte de la CLI relayé", () => {
    expect(parse({ type: "connector.add_failed", requestId: "a b", reason: "failed" })).toBeNull();
    const message = parse({
      type: "connector.add_failed",
      requestId: "r1",
      reason: "failed",
      stderr: "C:\\Users\\moi\\.claude.json: TOKEN=abc",
    });
    expect(JSON.stringify(message)).not.toContain("TOKEN");
  });

  it.each(CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS)(
    "connector.remove_failed (%s) passe tel quel",
    (reason) => {
      const event = { type: "connector.remove_failed", requestId: "r1", reason };
      expect(parse(event)).toEqual(event);
    },
  );

  it("connector.remove_failed : raison hors union lue « failed », requestId invalide rejeté", () => {
    expect(parse({ type: "connector.remove_failed", requestId: "r1", reason: 12 })).toEqual({
      type: "connector.remove_failed",
      requestId: "r1",
      reason: "failed",
    });
    expect(parse({ type: "connector.remove_failed", requestId: "", reason: "failed" })).toBeNull();
  });

  it("connector.login_started : nom valide, sinon rejeté", () => {
    expect(parse({ type: "connector.login_started", name: "claude.ai Figma" })).toEqual({
      type: "connector.login_started",
      name: "claude.ai Figma",
    });
    expect(parse({ type: "connector.login_started", name: "" })).toBeNull();
    expect(parse({ type: "connector.login_started" })).toBeNull();
  });

  it.each(CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS)(
    "connector.login_failed (%s) passe tel quel",
    (reason) => {
      const event = { type: "connector.login_failed", name: "figma", reason };
      expect(parse(event)).toEqual(event);
    },
  );

  it("connector.login_failed : raison hors union lue « failed », nom invalide rejeté", () => {
    expect(parse({ type: "connector.login_failed", name: "figma", reason: "zzz" })).toEqual({
      type: "connector.login_failed",
      name: "figma",
      reason: "failed",
    });
    expect(
      parse({ type: "connector.login_failed", name: "a".repeat(101), reason: "failed" }),
    ).toBeNull();
  });
});

describe("autorisation automatique d'un connecteur (#297, v28)", () => {
  it("les types sont déclarés dans la liste exhaustive des événements", () => {
    expect(BRIDGE_EVENT_TYPES).toContain("connector.trusted");
    expect(BRIDGE_EVENT_TYPES).toContain("connector.trust_failed");
  });

  it("connectors.listed : autoAllowed booléen conservé, absent s'il manque (liste d'un bridge v27)", () => {
    const event = listed([
      userHttp({ autoAllowed: true }),
      userStdio({ autoAllowed: false }),
      claudeai({ autoAllowed: true }),
    ]);
    expect(parse(event)).toEqual(event);
    const old = listed([userHttp()]);
    expect(parse(old)).toEqual(old);
  });

  it("autoAllowed non booléen : ignoré, le connecteur reste listé", () => {
    const parsed = parse(listed([userHttp({ autoAllowed: "oui" })])) as {
      connectors: Json[];
    } | null;
    expect(parsed?.connectors).toHaveLength(1);
    expect(parsed?.connectors[0]).not.toHaveProperty("autoAllowed");
  });

  it("un connecteur géré n'est jamais lu « autorisé »", () => {
    const parsed = parse(listed([managed({ autoAllowed: true })])) as {
      connectors: Json[];
    } | null;
    expect(parsed?.connectors[0]?.autoAllowed).toBe(false);
  });

  it("connector.trusted : nom valide et booléen exigés, rien d'autre recopié", () => {
    expect(parse({ type: "connector.trusted", name: "figma", trusted: true, secret: "x" })).toEqual(
      { type: "connector.trusted", name: "figma", trusted: true },
    );
    expect(parse({ type: "connector.trusted", name: "figma", trusted: "oui" })).toBeNull();
    expect(parse({ type: "connector.trusted", name: " figma", trusted: true })).toBeNull();
  });

  it.each(CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS)(
    "connector.trust_failed (%s) passe tel quel",
    (reason) => {
      const event = { type: "connector.trust_failed", name: "figma", reason };
      expect(parse(event)).toEqual(event);
    },
  );

  it("connector.trust_failed : raison hors union lue « failed », nom invalide rejeté", () => {
    expect(parse({ type: "connector.trust_failed", name: "figma", reason: "boom" })).toEqual({
      type: "connector.trust_failed",
      name: "figma",
      reason: "failed",
    });
    expect(parse({ type: "connector.trust_failed", name: "", reason: "not_found" })).toBeNull();
  });
});
