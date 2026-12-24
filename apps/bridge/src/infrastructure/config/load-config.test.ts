import { DEFAULT_ALLOWED_ORIGINS, DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { DEFAULT_BRIDGE_CAPACITY } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./load-config";

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    const config = loadConfig({});
    expect(config.port).toBe(DEFAULT_BRIDGE_PORT);
    expect(config.host).toBe("127.0.0.1");
    expect(config.allowedOrigins).toEqual([...DEFAULT_ALLOWED_ORIGINS]);
    expect(config.token).toBeUndefined();
  });

  it("ajoute les origins de OPEN_SPACE_ALLOWED_ORIGINS (trim, vides ignorées, dédoublonnées)", () => {
    const config = loadConfig({
      OPEN_SPACE_ALLOWED_ORIGINS:
        " https://open-space.vercel.app , ,https://autre.example,http://localhost:3000",
    });
    expect(config.allowedOrigins).toEqual([
      ...DEFAULT_ALLOWED_ORIGINS,
      "https://open-space.vercel.app",
      "https://autre.example",
    ]);
  });

  it("lit le port et le token depuis l'environnement", () => {
    const config = loadConfig({
      OPEN_SPACE_BRIDGE_PORT: "5000",
      OPEN_SPACE_BRIDGE_TOKEN: " abcdefghijklmnop ",
    });
    expect(config.port).toBe(5000);
    expect(config.token).toBe("abcdefghijklmnop");
  });

  it("refuse un token personnalisé trop court (confondu avec un code d'appairage)", () => {
    expect(() => loadConfig({ OPEN_SPACE_BRIDGE_TOKEN: "secret" })).toThrow(
      /OPEN_SPACE_BRIDGE_TOKEN.*16 caractères/,
    );
    expect(() => loadConfig({ OPEN_SPACE_BRIDGE_TOKEN: "a".repeat(15) })).toThrow(/16 caractères/);
    expect(loadConfig({ OPEN_SPACE_BRIDGE_TOKEN: "a".repeat(16) }).token).toBe("a".repeat(16));
  });

  it("tolère le port 0 (port éphémère)", () => {
    expect(loadConfig({ OPEN_SPACE_BRIDGE_PORT: "0" }).port).toBe(0);
  });

  it.each(["abc", "-1", "65536", "12.5"])("rejette le port invalide %j", (port) => {
    expect(() => loadConfig({ OPEN_SPACE_BRIDGE_PORT: port })).toThrow(/OPEN_SPACE_BRIDGE_PORT/);
  });

  it("traite un port vide comme absent (pas de port éphémère silencieux)", () => {
    expect(loadConfig({ OPEN_SPACE_BRIDGE_PORT: "" }).port).toBe(DEFAULT_BRIDGE_PORT);
    expect(loadConfig({ OPEN_SPACE_BRIDGE_PORT: "  " }).port).toBe(DEFAULT_BRIDGE_PORT);
  });

  it("ignore un token vide", () => {
    expect(loadConfig({ OPEN_SPACE_BRIDGE_TOKEN: "   " }).token).toBeUndefined();
  });

  it("normalise les origins (slash final, majuscules)", () => {
    const config = loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "https://Open-Space.Vercel.app/" });
    expect(config.allowedOrigins).toContain("https://open-space.vercel.app");
  });

  it("rejette une origin invalide ou non http(s)", () => {
    expect(() => loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "pas une url" })).toThrow(/invalide/);
    expect(() => loadConfig({ OPEN_SPACE_ALLOWED_ORIGINS: "ftp://x.example" })).toThrow(
      /protocole/,
    );
  });

  it("force toujours l'hôte 127.0.0.1", () => {
    const config = loadConfig({ OPEN_SPACE_BRIDGE_HOST: "0.0.0.0", HOST: "0.0.0.0" });
    expect(config.host).toBe("127.0.0.1");
  });
});

describe("loadConfig : agents", () => {
  it("sans variable d'environnement, l'ordinateur accepte 10 agents (#410)", () => {
    expect(DEFAULT_BRIDGE_CAPACITY).toBe(10);
    expect(loadConfig({}).maxConcurrentAgents).toBe(DEFAULT_BRIDGE_CAPACITY);
  });

  it("la variable d'environnement l'emporte, plus basse ou plus haute que le défaut (#410)", () => {
    for (const value of ["2", "12"]) {
      const config = loadConfig({ OPEN_SPACE_MAX_CONCURRENT_AGENTS: value });
      expect(config.maxConcurrentAgents).toBe(Number(value));
    }
  });

  it("applique les défauts (racine ~/OpenSpace, capacité par défaut)", () => {
    const config = loadConfig({}, "/home/u");
    expect(config.workspaceRoot).toBe("/home/u/OpenSpace");
    expect(config.maxConcurrentAgents).toBe(DEFAULT_BRIDGE_CAPACITY);
  });

  it("lit la racine et la capacité depuis l'environnement", () => {
    const config = loadConfig(
      { OPEN_SPACE_WORKSPACE_ROOT: "~/ws", OPEN_SPACE_MAX_CONCURRENT_AGENTS: "5" },
      "/home/u",
    );
    expect(config.workspaceRoot).toBe("/home/u/ws");
    expect(config.maxConcurrentAgents).toBe(5);
  });

  it("refuse / , le dossier personnel et les chemins relatifs", () => {
    for (const root of ["/", "/home/u", "~", "relatif", "/home", "/home/"]) {
      expect(() => loadConfig({ OPEN_SPACE_WORKSPACE_ROOT: root }, "/home/u")).toThrow(
        /OPEN_SPACE_WORKSPACE_ROOT/,
      );
    }
  });

  it.each(["0", "-1", "1.5", "abc"])("refuse une capacité invalide %j", (value) => {
    expect(() => loadConfig({ OPEN_SPACE_MAX_CONCURRENT_AGENTS: value })).toThrow(
      /OPEN_SPACE_MAX_CONCURRENT_AGENTS/,
    );
  });
});

describe("loadConfig : outils (#117)", () => {
  it("dossier de données ~/.open-space et plugins ~/.open-space/plugins par défaut", () => {
    const config = loadConfig({}, "/home/u");
    expect(config.dataDir).toBe("/home/u/.open-space");
    expect(config.pluginsRoot).toBe("/home/u/.open-space/plugins");
  });

  it("OPEN_SPACE_PLUGINS_ROOT : chemin absolu, ~ développé, normalisé", () => {
    expect(loadConfig({ OPEN_SPACE_PLUGINS_ROOT: "~/mes-plugins" }, "/home/u").pluginsRoot).toBe(
      "/home/u/mes-plugins",
    );
    expect(
      loadConfig({ OPEN_SPACE_PLUGINS_ROOT: "/opt/plugins/../p" }, "/home/u").pluginsRoot,
    ).toBe("/opt/p");
  });

  it("variable vide = absente ; chemin relatif ou racine du disque refusés", () => {
    expect(loadConfig({ OPEN_SPACE_PLUGINS_ROOT: "  " }, "/home/u").pluginsRoot).toBe(
      "/home/u/.open-space/plugins",
    );
    for (const root of ["plugins", "./plugins", "/", "~"]) {
      expect(() => loadConfig({ OPEN_SPACE_PLUGINS_ROOT: root }, "/home/u")).toThrow(
        /OPEN_SPACE_PLUGINS_ROOT/,
      );
    }
  });

  it.each([
    ["plugins = racine de l'espace de travail", { OPEN_SPACE_PLUGINS_ROOT: "/w" }],
    ["plugins dans l'espace de travail", { OPEN_SPACE_PLUGINS_ROOT: "/w/plugins" }],
    ["plugins contenant l'espace de travail", { OPEN_SPACE_PLUGINS_ROOT: "/opt" }],
  ])("refuse le chevauchement des dossiers : %s", (_name, extra) => {
    const root =
      "OPEN_SPACE_PLUGINS_ROOT" in extra && extra.OPEN_SPACE_PLUGINS_ROOT === "/opt"
        ? "/opt/w"
        : "/w";
    expect(() => loadConfig({ OPEN_SPACE_WORKSPACE_ROOT: root, ...extra }, "/home/u")).toThrow(
      /chevauch/i,
    );
  });

  it("refuse un espace de travail dans le dossier de données", () => {
    expect(() =>
      loadConfig({ OPEN_SPACE_WORKSPACE_ROOT: "/home/u/.open-space/projets" }, "/home/u"),
    ).toThrow(/chevauch/i);
  });

  it("dossiers voisins : acceptés", () => {
    expect(() =>
      loadConfig(
        { OPEN_SPACE_WORKSPACE_ROOT: "/w", OPEN_SPACE_PLUGINS_ROOT: "/opt/plugins" },
        "/home/u",
      ),
    ).not.toThrow();
  });
});

describe("loadConfig : binaire Claude (#81)", () => {
  it("absent par défaut, ou variable vide : le SDK cherche son binaire lui-même", () => {
    expect(loadConfig({}, "/home/u").claudeExecutable).toBeUndefined();
    expect(
      loadConfig({ OPEN_SPACE_CLAUDE_EXECUTABLE: "  " }, "/home/u").claudeExecutable,
    ).toBeUndefined();
  });

  it("OPEN_SPACE_CLAUDE_EXECUTABLE : chemin absolu normalisé (binaire embarqué par l'app de bureau)", () => {
    expect(
      loadConfig(
        { OPEN_SPACE_CLAUDE_EXECUTABLE: " /opt/Open Space/resources/claude/../claude/claude " },
        "/home/u",
        (file) => file === "/opt/Open Space/resources/claude/claude",
      ).claudeExecutable,
    ).toBe("/opt/Open Space/resources/claude/claude");
  });

  it("refuse un binaire introuvable au chargement, avec un message clair", () => {
    const checked: string[] = [];
    expect(() =>
      loadConfig({ OPEN_SPACE_CLAUDE_EXECUTABLE: "/opt/absent/claude" }, "/home/u", (file) => {
        checked.push(file);
        return false;
      }),
    ).toThrow("OPEN_SPACE_CLAUDE_EXECUTABLE introuvable (fichier absent) : /opt/absent/claude");
    expect(checked).toEqual(["/opt/absent/claude"]);
  });

  it("par défaut, vérifie sur le disque", () => {
    expect(() =>
      loadConfig({ OPEN_SPACE_CLAUDE_EXECUTABLE: "/chemin/qui/n-existe/pas/claude" }, "/home/u"),
    ).toThrow(/introuvable/);
  });

  it("refuse un chemin relatif (il dépendrait du dossier courant)", () => {
    expect(() => loadConfig({ OPEN_SPACE_CLAUDE_EXECUTABLE: "claude" }, "/home/u")).toThrow(
      /OPEN_SPACE_CLAUDE_EXECUTABLE/,
    );
  });
});
