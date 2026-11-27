import { describe, expect, it } from "vitest";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";
import { permissionView, type Requester } from "./permission-view";

const WHO: Requester = {
  name: "Quentin",
  role: "Testeur",
  officeName: "Studio Web",
  initial: "Q",
  color: "#DB2777",
};

function request(overrides: Partial<PermissionRequest> = {}): PermissionRequest {
  return {
    requestId: "r1",
    agentId: "a1",
    taskId: "t1",
    toolUseId: "u1",
    tool: "Bash",
    title: "pnpm test",
    input: { command: "pnpm test" },
    truncated: false,
    expiresAt: 1_000_000 + 272_000,
    ...overrides,
  };
}

const view = (r: PermissionRequest, extra: { index?: number; total?: number } = {}) =>
  permissionView({ request: r, requester: WHO, now: 1_000_000, index: 0, total: 1, ...extra });

describe("permissionView", () => {
  it("décrit une commande en mots simples, avec la commande exacte", () => {
    const v = view(request());
    expect(v.action).toBe("Lancer une commande dans votre projet");
    expect(v.headline).toBe("Quentin aimerait lancer une commande");
    expect(v.kind).toBe("command");
    expect(v.detail).toBe("pnpm test");
    expect(v.risk).toMatch(/commande/i);
  });

  it.each(["Edit", "Write", "MultiEdit", "NotebookEdit"])("%s : modifier un fichier", (tool) => {
    const v = view(request({ tool, input: { file_path: "src/a.ts" } }));
    expect(v.action).toBe("Modifier un fichier de votre projet");
    expect(v.kind).toBe("file");
    expect(v.detail).toBe("src/a.ts");
  });

  it("Edit montre l'ancien et le nouveau texte, en texte brut", () => {
    const v = view(
      request({
        tool: "Edit",
        input: { file_path: "a.ts", old_string: "<b>vieux</b>", new_string: "neuf" },
      }),
    );
    expect(v.before).toBe("<b>vieux</b>");
    expect(v.after).toBe("neuf");
  });

  it("Edit sans ancien ni nouveau texte : pas de comparaison", () => {
    const v = view(request({ tool: "Edit", input: { file_path: "a.ts" } }));
    expect(v.before).toBeUndefined();
    expect(v.after).toBeUndefined();
  });

  it.each([
    ["WebFetch", { url: "https://x.fr" }, "https://x.fr"],
    ["WebSearch", { query: "chats" }, "chats"],
  ])("%s : consulter un site", (tool, input, detail) => {
    const v = view(request({ tool, input }));
    expect(v.action).toBe("Consulter un site");
    expect(v.detail).toBe(detail);
  });

  it("NotebookEdit : montre le nouveau code, la cellule et le mode", () => {
    const v = view(
      request({
        tool: "NotebookEdit",
        input: {
          notebook_path: "n.ipynb",
          new_source: "print(1)",
          cell_id: "c3",
          edit_mode: "replace",
        },
      }),
    );
    expect(v.detail).toBe("n.ipynb");
    expect(v.after).toBe("print(1)");
    expect(v.action).toBe("Modifier un fichier de votre projet");
    expect(v.extra).toBe("Cellule c3 · mode replace");
  });

  it("MultiEdit : résume les modifications, bornées", () => {
    const edits = Array.from({ length: 5 }, (_, i) => ({
      old_string: `ancien ${i}`,
      new_string: `nouveau ${i}`,
    }));
    const v = view(request({ tool: "MultiEdit", input: { file_path: "a.ts", edits } }));
    expect(v.extra).toBe("5 modifications dans ce fichier (la première est montrée)");
    expect(v.before).toBe("ancien 0");
    expect(v.after).toBe("nouveau 0");
    const long = view(
      request({
        tool: "MultiEdit",
        input: { file_path: "a.ts", edits: [{ old_string: "x".repeat(5000), new_string: "y" }] },
      }),
    );
    expect(long.before!.length).toBeLessThanOrEqual(600);
    expect(long.extra).toBe("1 modification dans ce fichier");
  });

  it("outil de fichier sans champ connu : entrée brute en texte, bornée", () => {
    const v = view(
      request({ tool: "Write", input: { zorg: "x".repeat(5000) }, detail: undefined, title: "" }),
    );
    expect(v.detail.startsWith('{"zorg":"xxx')).toBe(true);
    expect(v.detail.length).toBeLessThanOrEqual(600);
  });

  it("outil inconnu : libellé générique, détail ou titre", () => {
    expect(view(request({ tool: "Zorg", input: null, detail: "d", title: "t" })).detail).toBe("d");
    const v = view(request({ tool: "Zorg", input: undefined, detail: undefined, title: "t" }));
    expect(v.action).toBe("Faire une action dans votre projet");
    expect(v.detail).toBe("t");
  });

  it("entrée absente ou mal formée : repli sur le détail puis le titre", () => {
    expect(view(request({ input: { command: 42 }, detail: "ls" })).detail).toBe("ls");
    expect(view(request({ input: "n'importe quoi", detail: undefined })).detail).toBe("pnpm test");
  });

  it("signale un détail incomplet", () => {
    expect(view(request({ truncated: true })).incomplete).toBe("Détail incomplet");
    expect(view(request()).incomplete).toBeNull();
  });

  it("compte à rebours m:ss, jamais négatif", () => {
    expect(view(request()).countdown).toBe("Sans réponse, refusée dans 4:32");
    expect(view(request({ expiresAt: 1_000_000 + 5_100 })).countdown).toBe(
      "Sans réponse, refusée dans 0:06",
    );
    expect(view(request({ expiresAt: 0 })).countdown).toBe("Sans réponse, refusée dans 0:00");
  });

  it("position dans la file", () => {
    expect(view(request(), { index: 1, total: 3 }).position).toBe("Demande 2 sur 3");
  });

  it("qui demande", () => {
    expect(view(request()).who).toBe(WHO);
  });
});
