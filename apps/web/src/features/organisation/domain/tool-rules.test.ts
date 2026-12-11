import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  PARENT_PATH_SEGMENT,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  TOOL_PATH_SEPARATOR,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";

// Règles pures de détection partagées par le web (`tool.ts`) et le bridge (liaison #117, découverte
// des outils installés dans Claude #148) : elles vivent dans le shared kernel, qui n'a pas de lanceur
// de tests (uniquement `tsc`). On les vérifie ici, du côté qui les applique à la saisie, sur des
// valeurs tirées des configurations réelles de Claude Code et de Claude Desktop.

describe("chemin d'un plugin (shared kernel)", () => {
  it.each(["/usr/lib/plugin", "\\\\srv\\p", "C:\\p", "c:/p", "~/p", "~"])(
    "reconnaît un chemin non relatif : %s",
    (path) => {
      expect(ABSOLUTE_TOOL_PATH_PATTERN.test(path)).toBe(true);
    },
  );

  it.each(["plugins/mon-plugin", "mon..plugin", "a~b", "./p"])(
    "laisse passer un chemin relatif : %s",
    (path) => {
      expect(ABSOLUTE_TOOL_PATH_PATTERN.test(path)).toBe(false);
    },
  );

  it("découpe sur les deux séparateurs et nomme le segment parent", () => {
    expect("a/b\\c".split(TOOL_PATH_SEPARATOR)).toEqual(["a", "b", "c"]);
    expect("plugins/../hors".split(TOOL_PATH_SEPARATOR)).toContain(PARENT_PATH_SEGMENT);
    expect("mon..plugin/v1".split(TOOL_PATH_SEPARATOR)).not.toContain(PARENT_PATH_SEGMENT);
  });
});

describe("commande tirée d'une configuration de Claude (shared kernel)", () => {
  it.each([
    "npx -y @modelcontextprotocol/server-postgres postgresql://u:p@h/db --password hunter2",
    "uvx mcp-server --api-key=abc",
    "npx serveur ghp_abcdefghijklmnop",
    "docker run -e GITHUB_TOKEN=abc image",
  ])("détecte un secret dans les arguments : %s", (command) => {
    expect(SECRET_IN_COMMAND.test(command)).toBe(true);
  });

  it.each(["npx -y @modelcontextprotocol/server-github", "uvx mcp-server-git --repository x"])(
    "ne voit aucun secret dans %s",
    (command) => {
      expect(SECRET_IN_COMMAND.test(command)).toBe(false);
    },
  );

  it.each([
    "npx serveur ${GITHUB_TOKEN}",
    "node ${CLAUDE_PLUGIN_ROOT}/server.js",
    "npx serveur ${API_KEY:-x}",
  ])("refuse une référence d'environnement, jamais expansée : %s", (command) => {
    expect(SHELL_METACHARACTERS.test(command)).toBe(true);
  });
});

describe("paramètre d'URL (shared kernel)", () => {
  it.each(["token", "api_key", "access_token", "X-Signature", "sig", "password"])(
    "nomme un secret : %s",
    (name) => {
      expect(SECRET_PARAMETER_NAME.test(name)).toBe(true);
    },
  );

  it.each(["workspace", "team", "q"])("ne nomme pas un secret : %s", (name) => {
    expect(SECRET_PARAMETER_NAME.test(name)).toBe(false);
  });
});
