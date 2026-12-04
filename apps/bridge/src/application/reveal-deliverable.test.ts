import { MAX_DELIVERABLE_READ_BYTES } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceEvent } from "../domain/workspace/events";
import { FakeFileRevealer } from "../testing/fake-deliverable-ports";
import { FakeLogger } from "../testing/fake-logger";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { RevealDeliverable } from "./reveal-deliverable";

function setup() {
  const fs = new InMemoryWorkspaceFileSystem().addDir("/ws/projet").addDir("/ws/autre");
  const revealer = new FakeFileRevealer();
  const logger = new FakeLogger();
  const reveal = new RevealDeliverable({ fs, workspaceRoot: "/ws", revealer, logger });
  return { fs, revealer, logger, reveal };
}

const req = (
  path: string,
  over: Partial<{ requestId: string; workingDirectory: string }> = {},
) => ({
  requestId: "r1",
  workingDirectory: "projet",
  path,
  ...over,
});

describe("RevealDeliverable", () => {
  it("ouvre l'explorateur sur le chemin réel du fichier puis répond revealed", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/docs/plan.md", "x");
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("docs/plan.md"), (e) => events.push(e));
    await vi.waitFor(() =>
      expect(events).toEqual([{ kind: "DeliverableRevealed", requestId: "r1" }]),
    );
    expect(s.revealer.revealed).toEqual(["/ws/projet/docs/plan.md"]);
  });

  it("n'a pas la borne de taille de la lecture", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/gros.bin", Buffer.alloc(MAX_DELIVERABLE_READ_BYTES + 1));
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("gros.bin"), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]!.kind).toBe("DeliverableRevealed");
  });

  it.each([
    ["chemin invalide", "../autre/a.md", {}, "invalid_request"],
    ["chemin absolu", "/etc/passwd", {}, "invalid_request"],
    ["antislash", "a\\b", {}, "invalid_request"],
    ["sensible", ".env", {}, "sensitive"],
    ["dossier .git", ".git/config", {}, "sensitive"],
    ["absent", "absent.md", {}, "not_found"],
    ["projet hors racine", "a.md", { workingDirectory: "../etc" }, "outside_project"],
    ["projet inexistant", "a.md", { workingDirectory: "nope" }, "not_found"],
    ["dossier", "docs", {}, "not_a_file"],
    ["lien sortant", "lien.md", {}, "outside_project"],
    ["lien vers .env", "notes.txt", {}, "sensitive"],
  ])("refus (%s) : %s -> %s, l'explorateur n'est pas lancé", async (_n, path, over, reason) => {
    const s = setup();
    s.fs
      .addDir("/ws/projet/docs")
      .addFile("/ws/autre/a.md", "x")
      .addFile("/ws/projet/.env", "S=1")
      .addFile("/ws/projet/.git/config", "x")
      .addLink("/ws/projet/lien.md", "/ws/autre/a.md")
      .addLink("/ws/projet/notes.txt", "/ws/projet/.env");
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req(path, over), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toEqual({ kind: "DeliverableAccessFailed", requestId: "r1", reason });
    expect(s.revealer.revealed).toEqual([]);
  });

  it("explorateur indisponible : deliverable.failed reveal_unavailable", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.md", "x");
    s.revealer.outcome = "unavailable";
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("a.md"), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toEqual({
      kind: "DeliverableAccessFailed",
      requestId: "r1",
      reason: "reveal_unavailable",
    });
  });

  it("un seul reveal en cours par connexion : les suivants reçoivent superseded jusqu'à la réponse", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.md", "x");
    s.revealer.hold();
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("a.md", { requestId: "r1" }), (e) => events.push(e));
    s.reveal.execute("c1", req("a.md", { requestId: "r2" }), (e) => events.push(e));
    expect(s.revealer.revealed).toEqual(["/ws/projet/a.md"]);
    expect(events).toEqual([
      { kind: "DeliverableAccessFailed", requestId: "r2", reason: "superseded" },
    ]);
    s.revealer.releaseAll();
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events[1]).toEqual({ kind: "DeliverableRevealed", requestId: "r1" });
    // Après la réponse, un nouveau reveal est accepté.
    s.revealer.hold(false);
    s.reveal.execute("c1", req("a.md", { requestId: "r3" }), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(3));
    expect(events[2]).toEqual({ kind: "DeliverableRevealed", requestId: "r3" });
  });

  it("des connexions différentes ne se bloquent pas", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.md", "x");
    s.revealer.hold();
    s.reveal.execute("c1", req("a.md", { requestId: "r1" }), () => {});
    s.reveal.execute("c2", req("a.md", { requestId: "r2" }), () => {});
    expect(s.revealer.revealed).toHaveLength(2);
  });

  it("connexion fermée avant la réponse : rien n'est envoyé, le reveal suivant est possible", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.md", "x");
    s.revealer.hold();
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("a.md"), (e) => events.push(e));
    s.reveal.release("c1");
    s.revealer.releaseAll();
    await vi.waitFor(() => expect(s.revealer.pending).toBe(0));
    expect(events).toEqual([]);
    s.revealer.hold(false);
    s.reveal.execute("c1", req("a.md", { requestId: "r2" }), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(1));
  });

  it("ne journalise ni chemin ni dossier", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/docs/rapport-confidentiel.md", "x");
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("docs/rapport-confidentiel.md"), (e) => events.push(e));
    s.reveal.execute("c2", req(".env", { requestId: "r2" }), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(2));
    const logged = [...s.logger.infos, ...s.logger.errors].join("\n");
    expect(logged).toMatch(/r1/);
    for (const forbidden of ["rapport-confidentiel", "projet", "docs", ".env"]) {
      expect(logged).not.toContain(forbidden);
    }
  });
});

describe("RevealDeliverable — cas limites", () => {
  it("dossier de travail sensible : refus sensitive, explorateur non lancé", async () => {
    const s = setup();
    s.fs.addFile("/ws/repo/.git/config", "x");
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("config", { workingDirectory: "repo/.git" }), (e) => events.push(e));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toMatchObject({ kind: "DeliverableAccessFailed", reason: "sensitive" });
    expect(s.revealer.revealed).toEqual([]);
  });

  it("un second reveal pendant un reveal en cours reçoit tout de suite superseded", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.md", "x");
    s.revealer.hold();
    const events: WorkspaceEvent[] = [];
    s.reveal.execute("c1", req("a.md", { requestId: "r1" }), (e) => events.push(e));
    s.reveal.execute("c1", req("a.md", { requestId: "r2" }), (e) => events.push(e));
    expect(events).toEqual([
      { kind: "DeliverableAccessFailed", requestId: "r2", reason: "superseded" },
    ]);
    expect(s.revealer.revealed).toHaveLength(1);
  });
});
