import { MAX_DELIVERABLES_PER_TASK, type TaskUsage } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { FakeLaunch } from "../testing/fake-agent-session-launcher";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.01,
  durationMs: 12,
  numTurns: 2,
};

function start() {
  const h = createHarness();
  h.fs.addDir("/ws/projet").addFile("/ws/projet/existant.md", "ancien");
  h.core.assignTask.execute(assignCommand());
  return { h, launch: h.launcher.launches[0]! as FakeLaunch };
}
type Started = ReturnType<typeof start>;

/** Un `Write` : `tool_use`, écriture sur le disque (si `content`), puis résultat. */
async function write(
  { h, launch }: Started,
  toolUseId: string,
  filePath: string,
  options: { content?: string; isError?: boolean; tool?: string; absolute?: string } = {},
): Promise<void> {
  launch.push({
    kind: "tool_use",
    toolUseId,
    tool: options.tool ?? "Write",
    input: { file_path: filePath, content: "..." },
  });
  // Le flux est asynchrone : l'écriture n'a lieu qu'une fois le `tool_use` traité par le cœur.
  await vi.waitFor(() =>
    expect(h.publisher.ofKind("ToolUsed").some((e) => e.toolUseId === toolUseId)).toBe(true),
  );
  if (options.content !== undefined) h.fs.addFile(options.absolute ?? filePath, options.content);
  launch.push({
    kind: "tool_results",
    results: [{ toolUseId, isError: options.isError ?? false, content: "ok" }],
  });
}

async function finish({ h, launch }: Started) {
  launch.push({ kind: "completed", result: "fini", usage });
  await vi.waitFor(() => expect(h.publisher.ofKind("TaskCompleted")).toHaveLength(1));
  return h.publisher.ofKind("TaskCompleted")[0]!;
}

describe("livrables : fichiers créés par Write", () => {
  it("un Write sur un fichier absent devient un livrable `created` mesuré à la fin", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/docs/plan.md", { content: "1234" });
    const event = await finish(s);
    expect(event.deliverables).toEqual([
      { path: "docs/plan.md", title: "plan.md", bytes: 4, origin: "created" },
    ]);
    expect(event.deliverablesTruncated).toBeUndefined();
  });

  it("accepte un chemin relatif au dossier de travail", async () => {
    const s = start();
    await write(s, "u1", "docs/plan.md", { content: "12", absolute: "/ws/projet/docs/plan.md" });
    expect((await finish(s)).deliverables).toEqual([
      { path: "docs/plan.md", title: "plan.md", bytes: 2, origin: "created" },
    ]);
  });

  it("un Write sur un fichier qui existait déjà n'est pas un livrable", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/existant.md", { content: "nouveau" });
    expect((await finish(s)).deliverables).toBeUndefined();
  });

  it("un Write en erreur n'est pas un livrable", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/a.md", { isError: true });
    expect((await finish(s)).deliverables).toBeUndefined();
  });

  it("Edit et MultiEdit ne produisent aucun livrable", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/a.md", { tool: "Edit", content: "x" });
    await write(s, "u2", "/ws/projet/b.md", { tool: "MultiEdit", content: "x" });
    expect((await finish(s)).deliverables).toBeUndefined();
  });

  it("un fichier créé hors du dossier de travail est ignoré", async () => {
    const s = start();
    await write(s, "u1", "/ws/autre/a.md", { content: "x" });
    await write(s, "u2", "../autre/b.md", { content: "x", absolute: "/ws/autre/b.md" });
    expect((await finish(s)).deliverables).toBeUndefined();
  });

  it("un fichier sensible créé est ignoré", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/.env", { content: "SECRET=1" });
    await write(s, "u2", "/ws/projet/cle.pem", { content: "x" });
    await write(s, "u3", "/ws/projet/.git/hooks/pre-commit", { content: "x" });
    expect((await finish(s)).deliverables).toBeUndefined();
  });

  it("un fichier supprimé avant la fin est retiré", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/a.md", { content: "x" });
    await write(s, "u2", "/ws/projet/b.md", { content: "xx" });
    s.h.fs.remove("/ws/projet/a.md");
    expect((await finish(s)).deliverables?.map((d) => d.path)).toEqual(["b.md"]);
  });

  it("au-delà de MAX_DELIVERABLES_PER_TASK : tronqué et signalé", async () => {
    const s = start();
    for (let i = 0; i < MAX_DELIVERABLES_PER_TASK + 5; i += 1) {
      await write(s, `u${i}`, `/ws/projet/f${i}.md`, { content: "x" });
    }
    const event = await finish(s);
    expect(event.deliverables).toHaveLength(MAX_DELIVERABLES_PER_TASK);
    expect(event.deliverablesTruncated).toBe(true);
  });

  it("une fin sans livrable n'a ni liste ni drapeau", async () => {
    const event = await finish(start());
    expect(event).not.toHaveProperty("deliverables");
    expect(event).not.toHaveProperty("deliverablesTruncated");
  });

  it("les livrables sont rejoués dans l'instantané (journal des fins)", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/a.md", { content: "xy" });
    await finish(s);
    const replay = new RecordingEventPublisher();
    s.h.core.snapshotSessions.execute(replay);
    const snapshot = replay.ofKind("SessionsSnapshot")[0]!;
    expect(snapshot.finished[0]).toMatchObject({
      kind: "TaskCompleted",
      deliverables: [{ path: "a.md", bytes: 2, origin: "created" }],
    });
  });
});

describe("livrables : outil declare_deliverable", () => {
  it("accepte un fichier régulier du projet, avec son titre", async () => {
    const s = start();
    s.h.fs.addFile("/ws/projet/maquette.html", "<html>");
    expect(
      s.launch.callbacks.declareDeliverable({ path: "maquette.html", title: "Maquette" }),
    ).toEqual({
      accepted: true,
    });
    expect((await finish(s)).deliverables).toEqual([
      { path: "maquette.html", title: "Maquette", bytes: 6, origin: "declared" },
    ]);
  });

  it("accepte un chemin absolu situé dans le projet (converti en relatif)", async () => {
    const s = start();
    s.h.fs.addFile("/ws/projet/docs/plan.md", "x");
    expect(s.launch.callbacks.declareDeliverable({ path: "/ws/projet/docs/plan.md" })).toEqual({
      accepted: true,
    });
    expect((await finish(s)).deliverables).toEqual([
      { path: "docs/plan.md", title: "plan.md", bytes: 1, origin: "declared" },
    ]);
  });

  it("un fichier déclaré l'emporte sur un fichier créé du même chemin", async () => {
    const s = start();
    await write(s, "u1", "/ws/projet/a.md", { content: "x" });
    s.launch.callbacks.declareDeliverable({ path: "a.md", title: "Le plan" });
    expect((await finish(s)).deliverables).toEqual([
      { path: "a.md", title: "Le plan", bytes: 1, origin: "declared" },
    ]);
  });

  it.each([
    ["fichier absent", { path: "absent.md" }],
    ["dossier", { path: "docs" }],
    ["chemin avec ..", { path: "docs/../existant.md" }],
    ["chemin avec antislash", { path: "docs\\plan.md" }],
    ["hors du projet (absolu)", { path: "/ws/autre/a.md" }],
    ["hors du projet (relatif)", { path: "../autre/a.md" }],
    ["dossier sensible", { path: ".git/config" }],
    [".env", { path: ".env" }],
    ["clé", { path: "id_rsa" }],
    ["lien vers .env", { path: "lien.md" }],
    ["lien hors du projet", { path: "sortie.md" }],
    ["sans chemin", {}],
    ["chemin non textuel", { path: 12 }],
    ["titre non textuel", { path: "existant.md", title: 3 }],
    ["entrée absente", undefined],
  ])("refuse avec un message pour l'agent : %s", async (_name, input) => {
    const s = start();
    s.h.fs
      .addDir("/ws/projet/docs")
      .addFile("/ws/projet/.git/config", "x")
      .addFile("/ws/projet/.env", "S=1")
      .addFile("/ws/projet/id_rsa", "k")
      .addFile("/ws/autre/a.md", "x")
      .addLink("/ws/projet/lien.md", "/ws/projet/.env")
      .addLink("/ws/projet/sortie.md", "/ws/autre/a.md");
    const result = s.launch.callbacks.declareDeliverable(input);
    expect(result).toMatchObject({ accepted: false, message: expect.any(String) });
    // Le message ne reprend jamais le chemin demandé (pas de fuite sur le disque).
    const path = (input as { path?: unknown } | undefined)?.path;
    if (typeof path === "string" && path.length > 3) {
      expect((result as { message: string }).message).not.toContain(path);
    }
    expect((await finish(s)).deliverables).toBeUndefined();
  });

  it("refuse une fois la session terminée", async () => {
    const s = start();
    await finish(s);
    expect(s.launch.callbacks.declareDeliverable({ path: "existant.md" })).toMatchObject({
      accepted: false,
    });
  });

  it("un fichier déclaré remplacé ensuite par un lien sensible ou sortant est retiré à la fin", async () => {
    const s = start();
    s.h.fs
      .addFile("/ws/projet/a.md", "x")
      .addFile("/ws/projet/b.md", "x")
      .addFile("/ws/autre/c.md", "x");
    s.launch.callbacks.declareDeliverable({ path: "a.md" });
    s.launch.callbacks.declareDeliverable({ path: "b.md" });
    s.h.fs.remove("/ws/projet/a.md");
    s.h.fs.addLink("/ws/projet/a.md", "/ws/projet/.env");
    s.h.fs.addFile("/ws/projet/.env", "S=1");
    s.h.fs.remove("/ws/projet/b.md");
    s.h.fs.addLink("/ws/projet/b.md", "/ws/autre/c.md");
    expect((await finish(s)).deliverables).toBeUndefined();
  });
});

describe("livrables : durcissement (#124)", () => {
  it("declare_deliverable : absent, hors projet et lien sensible ont le même message (pas d'oracle)", () => {
    const s = start();
    s.h.fs
      .addFile("/ws/autre/a.md", "x")
      .addFile("/ws/projet/.env", "S=1")
      .addDir("/ws/projet/docs")
      .addLink("/ws/projet/sortie.md", "/ws/autre/a.md")
      .addLink("/ws/projet/notes.txt", "/ws/projet/.env");
    const messages = ["absent.md", "sortie.md", "notes.txt", "docs"].map(
      (path) => (s.launch.callbacks.declareDeliverable({ path }) as { message: string }).message,
    );
    expect(new Set(messages).size).toBe(1);
  });

  it("un projet dont un segment est sensible : declare_deliverable refuse, rien n'est mesuré", async () => {
    const h = createHarness();
    h.fs.addFile("/ws/repo/.git/config", "x");
    h.core.assignTask.execute(assignCommand({ spec: { workingDirectory: "repo/.git" } }));
    const launch = h.launcher.launches[0]! as FakeLaunch;
    expect(launch.callbacks.declareDeliverable({ path: "config" })).toMatchObject({
      accepted: false,
    });
    launch.push({ kind: "completed", result: "fini", usage });
    await vi.waitFor(() => expect(h.publisher.ofKind("TaskCompleted")).toHaveLength(1));
    expect(h.publisher.ofKind("TaskCompleted")[0]!.deliverables).toBeUndefined();
  });
});
