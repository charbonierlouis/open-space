import { describe, expect, it } from "vitest";
import { validateToolRef, type ToolRef } from "./tool-ref";

// Règles partagées avec le web (#148) : chemin de plugin (`ABSOLUTE_TOOL_PATH_PATTERN`,
// `TOOL_PATH_SEPARATOR`, `PARENT_PATH_SEGMENT`) et fragment d'URL. Le bridge ne doit ni accepter ce
// que le web refuse (chemin), ni refuser ce que le web accepte (fragment vide).

const plugin = (path: string): ToolRef => ({ kind: "plugin", id: "mon-plugin", name: "P", path });
const remote = (url: string): ToolRef => ({
  kind: "connector",
  id: "slack",
  name: "Slack",
  transport: "http",
  url,
});

describe("validateToolRef — chemin de plugin, règles partagées", () => {
  it.each(["~/bin/plugin", "~", "~plugin", " /etc", "\t\\etc", "D:plugin", "\\\\serveur\\partage"])(
    "chemin non relatif refusé : %j",
    (path) => {
      expect(validateToolRef(plugin(path)).ok).toBe(false);
    },
  );

  it("le chemin est rogné avant d'être jugé (comme dans le web)", () => {
    expect(validateToolRef(plugin("  acme/outils  "))).toMatchObject({
      ok: true,
      tool: { kind: "plugin", segments: ["acme", "outils"] },
    });
  });

  it("un segment « .. » entier est refusé, quel que soit le séparateur ; « mon..plugin » reste permis", () => {
    expect(validateToolRef(plugin("a/../b")).ok).toBe(false);
    expect(validateToolRef(plugin("a\\..\\b")).ok).toBe(false);
    expect(validateToolRef(plugin("mon..plugin")).ok).toBe(true);
  });
});

describe("validateToolRef — fragment d'URL aligné sur le web", () => {
  it("un fragment vide (« https://x.example/# ») est accepté : il ne porte aucun jeton", () => {
    expect(validateToolRef(remote("https://x.example/#")).ok).toBe(true);
  });

  it.each(["https://x.example/#frag", "https://x.example/mcp?a=1#access_token=abc"])(
    "un fragment non vide reste refusé : %s",
    (url) => {
      expect(validateToolRef(remote(url))).toMatchObject({
        ok: false,
        message: expect.stringMatching(/fragment/i),
      });
    },
  );
});
