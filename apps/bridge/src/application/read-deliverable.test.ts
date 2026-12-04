import {
  DELIVERABLE_CHUNK_DATA_LENGTH,
  MAX_DELIVERABLE_PATH_LENGTH,
  MAX_DELIVERABLE_READ_BYTES,
} from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceEvent } from "../domain/workspace/events";
import { FakeLogger } from "../testing/fake-logger";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { RecordingDeliverableTransport } from "../testing/fake-deliverable-ports";
import { ReadDeliverable } from "./read-deliverable";

/** Octets du fichier par morceau : 3 octets donnent 4 caractères base64. */
const BYTES_PER_CHUNK = (DELIVERABLE_CHUNK_DATA_LENGTH / 4) * 3;

function setup() {
  const fs = new InMemoryWorkspaceFileSystem().addDir("/ws/projet").addDir("/ws/autre");
  const logger = new FakeLogger();
  const read = new ReadDeliverable({ fs, workspaceRoot: "/ws", logger });
  return { fs, logger, read };
}

const request = (
  path: string,
  over: Partial<{ requestId: string; workingDirectory: string }> = {},
) => ({
  requestId: "r1",
  workingDirectory: "projet",
  path,
  ...over,
});

/** Lance une lecture et attend la fin du flux (dernier morceau ou échec). */
async function readAll(
  s: ReturnType<typeof setup>,
  path: string,
  over: Parameters<typeof request>[1] = {},
  conn = "c1",
) {
  const transport = new RecordingDeliverableTransport();
  s.read.execute(conn, request(path, over), transport);
  await vi.waitFor(() => expect(transport.events.length).toBeGreaterThan(0));
  await vi.waitFor(() => {
    const last = transport.events.at(-1)!;
    expect(
      last.kind === "DeliverableAccessFailed" ||
        (last.kind === "DeliverableChunkSent" && last.seq === last.total - 1),
    ).toBe(true);
  });
  return transport.events;
}

const failureOf = (events: WorkspaceEvent[]) => {
  expect(events).toHaveLength(1);
  const event = events[0]!;
  if (event.kind !== "DeliverableAccessFailed") throw new Error(`échec attendu : ${event.kind}`);
  return event;
};

describe("ReadDeliverable — contenu", () => {
  it("fichier ordinaire : un seul morceau base64 avec la taille totale", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/docs/plan.md", "bonjour");
    expect(await readAll(s, "docs/plan.md")).toEqual([
      {
        kind: "DeliverableChunkSent",
        requestId: "r1",
        seq: 0,
        total: 1,
        bytes: 7,
        data: Buffer.from("bonjour").toString("base64"),
      },
    ]);
  });

  it("fichier vide : un seul morceau, data vide", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/vide.txt", "");
    expect(await readAll(s, "vide.txt")).toEqual([
      { kind: "DeliverableChunkSent", requestId: "r1", seq: 0, total: 1, bytes: 0, data: "" },
    ]);
  });

  it("taille exacte d'un morceau : un morceau plein ; un octet de plus : deux morceaux", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/plein.bin", Buffer.alloc(BYTES_PER_CHUNK, 1));
    s.fs.addFile("/ws/projet/plus.bin", Buffer.alloc(BYTES_PER_CHUNK + 1, 2));
    const full = await readAll(s, "plein.bin");
    expect(full).toHaveLength(1);
    expect(full[0]).toMatchObject({ seq: 0, total: 1, bytes: BYTES_PER_CHUNK });
    expect((full[0] as { data: string }).data).toHaveLength(DELIVERABLE_CHUNK_DATA_LENGTH);
    const more = await readAll(s, "plus.bin", { requestId: "r2" }, "c2");
    expect(more.map((e) => (e as { seq: number }).seq)).toEqual([0, 1]);
    expect(more.map((e) => (e as { total: number }).total)).toEqual([2, 2]);
    expect(more.map((e) => (e as { data: string }).data.length)).toEqual([
      DELIVERABLE_CHUNK_DATA_LENGTH,
      4,
    ]);
    expect(more.every((e) => (e as { bytes: number }).bytes === BYTES_PER_CHUNK + 1)).toBe(true);
  });

  it("les morceaux, mis bout à bout, redonnent exactement le fichier (trois morceaux)", async () => {
    const s = setup();
    const content = Buffer.from(Array.from({ length: BYTES_PER_CHUNK * 2 + 5 }, (_, i) => i % 251));
    s.fs.addFile("/ws/projet/gros.bin", content);
    const events = await readAll(s, "gros.bin");
    expect(events).toHaveLength(3);
    const joined = Buffer.concat(
      events.map((e) => Buffer.from((e as { data: string }).data, "base64")),
    );
    expect(joined.equals(content)).toBe(true);
    for (const e of events) {
      expect((e as { data: string }).data.length).toBeLessThanOrEqual(
        DELIVERABLE_CHUNK_DATA_LENGTH,
      );
    }
  });

  it("au plus MAX_DELIVERABLE_READ_BYTES : lu ; au-delà : too_large avec la taille, sans morceau", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/limite.bin", Buffer.alloc(MAX_DELIVERABLE_READ_BYTES));
    s.fs.addFile("/ws/projet/trop.bin", Buffer.alloc(MAX_DELIVERABLE_READ_BYTES + 1));
    const ok = await readAll(s, "limite.bin");
    expect(ok.every((e) => e.kind === "DeliverableChunkSent")).toBe(true);
    const tooLarge = await readAll(s, "trop.bin", { requestId: "r2" }, "c2");
    expect(failureOf(tooLarge)).toEqual({
      kind: "DeliverableAccessFailed",
      requestId: "r2",
      reason: "too_large",
      bytes: MAX_DELIVERABLE_READ_BYTES + 1,
    });
  });

  it("attend la contre-pression avant chaque morceau", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/gros.bin", Buffer.alloc(BYTES_PER_CHUNK * 2 + 1));
    const transport = new RecordingDeliverableTransport();
    transport.hold();
    s.read.execute("c1", request("gros.bin"), transport);
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(1));
    expect(transport.events).toEqual([]);
    transport.releaseOne();
    await vi.waitFor(() => expect(transport.events).toHaveLength(1));
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(1));
    expect(transport.events).toHaveLength(1);
    transport.open();
    await vi.waitFor(() => expect(transport.events).toHaveLength(3));
  });
});

describe("ReadDeliverable — chemin demandé (invalid_request)", () => {
  it.each([
    ["absolu", "/etc/passwd"],
    ["absolu Windows", "C:/Windows/win.ini"],
    ["remontée", "../autre/a.md"],
    ["remontée profonde", "docs/../../autre/a.md"],
    ["antislash", "docs\\plan.md"],
    ["octet nul", "plan.md\0.png"],
    ["segment vide", "docs//plan.md"],
    ["segment courant", "./plan.md"],
    ["vide", ""],
    ["trop long", "a".repeat(MAX_DELIVERABLE_PATH_LENGTH + 1)],
  ])("%s", async (_name, path) => {
    const s = setup();
    s.fs.addFile("/ws/autre/a.md", "secret").addFile("/ws/projet/plan.md", "x");
    expect(failureOf(await readAll(s, path)).reason).toBe("invalid_request");
    expect(s.fs.reads).toEqual([]);
  });

  it("un dossier de travail vide est invalide", async () => {
    const s = setup();
    expect(failureOf(await readAll(s, "plan.md", { workingDirectory: "" })).reason).toBe(
      "invalid_request",
    );
  });

  it("les encodages ne sont jamais décodés : %2e%2e reste un nom de fichier (introuvable ici)", async () => {
    const s = setup();
    s.fs.addFile("/ws/autre/a.md", "secret");
    expect(failureOf(await readAll(s, "%2e%2e/autre/a.md")).reason).toBe("not_found");
    expect(failureOf(await readAll(s, "..%2fautre%2fa.md", { requestId: "r2" }, "c2")).reason).toBe(
      "not_found",
    );
  });
});

describe("ReadDeliverable — confinement au projet", () => {
  it("dossier de travail hors de la racine : outside_project", async () => {
    const s = setup();
    s.fs.addFile("/etc/passwd", "root");
    expect(failureOf(await readAll(s, "passwd", { workingDirectory: "/etc" })).reason).toBe(
      "outside_project",
    );
    expect(
      failureOf(await readAll(s, "passwd", { workingDirectory: "../etc", requestId: "r2" }, "c2"))
        .reason,
    ).toBe("outside_project");
    expect(s.fs.reads).toEqual([]);
  });

  it("projet inexistant : not_found", async () => {
    const s = setup();
    expect(failureOf(await readAll(s, "plan.md", { workingDirectory: "nope" })).reason).toBe(
      "not_found",
    );
  });

  it("fichier inexistant : not_found ; dossier : not_a_file", async () => {
    const s = setup();
    s.fs.addDir("/ws/projet/docs");
    expect(failureOf(await readAll(s, "absent.md")).reason).toBe("not_found");
    expect(failureOf(await readAll(s, "docs", { requestId: "r2" }, "c2")).reason).toBe(
      "not_a_file",
    );
  });

  it("lien symbolique vers un fichier hors du projet : outside_project, jamais lu", async () => {
    const s = setup();
    s.fs.addFile("/ws/autre/a.md", "secret").addLink("/ws/projet/lien.md", "/ws/autre/a.md");
    s.fs.addFile("/etc/passwd", "root").addLink("/ws/projet/passwd", "/etc/passwd");
    expect(failureOf(await readAll(s, "lien.md")).reason).toBe("outside_project");
    expect(failureOf(await readAll(s, "passwd", { requestId: "r2" }, "c2")).reason).toBe(
      "outside_project",
    );
    expect(s.fs.reads).toEqual([]);
  });

  it("dossier lien vers l'extérieur : outside_project", async () => {
    const s = setup();
    s.fs.addFile("/ws/autre/a.md", "secret").addLink("/ws/projet/sortie", "/ws/autre");
    expect(failureOf(await readAll(s, "sortie/a.md")).reason).toBe("outside_project");
  });

  it("lien vers un fichier du projet : lu", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/vrai.md", "ok").addLink("/ws/projet/lien.md", "/ws/projet/vrai.md");
    expect((await readAll(s, "lien.md"))[0]).toMatchObject({
      kind: "DeliverableChunkSent",
      bytes: 2,
    });
  });
});

describe("ReadDeliverable — fichiers sensibles", () => {
  it.each([
    ".env",
    ".env.local",
    ".env.production",
    "id_rsa",
    "id_ed25519",
    "cle.pem",
    "serveur.key",
    "store.p12",
    ".npmrc",
    ".git/config",
    ".ssh/known_hosts",
    "sous/dossier/.env",
    "sous/.aws/credentials",
    ".ENV",
  ])("%s est refusé (sensitive) sans être lu", async (path) => {
    const s = setup();
    s.fs.addFile(`/ws/projet/${path}`, "SECRET=1");
    expect(failureOf(await readAll(s, path)).reason).toBe("sensitive");
    expect(s.fs.reads).toEqual([]);
  });

  it("un fichier sensible inexistant est aussi « sensitive » (aucun oracle d'existence)", async () => {
    const s = setup();
    expect(failureOf(await readAll(s, ".env")).reason).toBe("sensitive");
  });

  it("lien ordinaire vers .env (chemin demandé anodin, chemin réel sensible) : sensitive", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/.env", "SECRET=1").addLink("/ws/projet/notes.txt", "/ws/projet/.env");
    expect(failureOf(await readAll(s, "notes.txt")).reason).toBe("sensitive");
    expect(s.fs.reads).toEqual([]);
  });

  it("lien vers .git/config ou une clé du projet : sensitive", async () => {
    const s = setup();
    s.fs
      .addFile("/ws/projet/.git/config", "x")
      .addFile("/ws/projet/cles/ma.pem", "x")
      .addLink("/ws/projet/a.txt", "/ws/projet/.git/config")
      .addLink("/ws/projet/b.txt", "/ws/projet/cles/ma.pem");
    expect(failureOf(await readAll(s, "a.txt")).reason).toBe("sensitive");
    expect(failureOf(await readAll(s, "b.txt", { requestId: "r2" }, "c2")).reason).toBe(
      "sensitive",
    );
  });

  it("un dossier de travail dont le chemin contient un segment sensible reste utilisable", async () => {
    const s = setup();
    s.fs.addFile("/ws/.aws-demo/plan.md", "ok");
    expect((await readAll(s, "plan.md", { workingDirectory: ".aws-demo" }))[0]).toMatchObject({
      kind: "DeliverableChunkSent",
    });
  });
});

describe("ReadDeliverable — une lecture à la fois par connexion", () => {
  it("une nouvelle lecture remplace la précédente : superseded pour l'ancienne, l'autre se termine", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.bin", Buffer.alloc(BYTES_PER_CHUNK * 2));
    s.fs.addFile("/ws/projet/b.md", "bravo");
    const transport = new RecordingDeliverableTransport();
    transport.hold();
    s.read.execute("c1", request("a.bin", { requestId: "r1" }), transport);
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(1));
    s.read.execute("c1", request("b.md", { requestId: "r2" }), transport);
    expect(transport.events).toEqual([
      { kind: "DeliverableAccessFailed", requestId: "r1", reason: "superseded" },
    ]);
    transport.open();
    await vi.waitFor(() => expect(transport.events).toHaveLength(2));
    expect(transport.events[1]).toMatchObject({ kind: "DeliverableChunkSent", requestId: "r2" });
    // L'ancienne lecture n'envoie plus rien.
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(0));
    expect(transport.events.filter((e) => e.requestId === "r1")).toHaveLength(1);
  });

  it("une lecture déjà terminée n'est pas déclarée remplacée", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.md", "a");
    const transport = new RecordingDeliverableTransport();
    s.read.execute("c1", request("a.md", { requestId: "r1" }), transport);
    await vi.waitFor(() => expect(transport.events).toHaveLength(1));
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(0));
    s.read.execute("c1", request("a.md", { requestId: "r2" }), transport);
    await vi.waitFor(() => expect(transport.events).toHaveLength(2));
    expect(transport.events.map((e) => e.kind)).toEqual([
      "DeliverableChunkSent",
      "DeliverableChunkSent",
    ]);
  });

  it("une demande refusée remplace aussi la lecture en cours", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.bin", Buffer.alloc(BYTES_PER_CHUNK * 2));
    const transport = new RecordingDeliverableTransport();
    transport.hold();
    s.read.execute("c1", request("a.bin", { requestId: "r1" }), transport);
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(1));
    s.read.execute("c1", request("../x", { requestId: "r2" }), transport);
    expect(transport.events.map((e) => [e.requestId, (e as { reason: string }).reason])).toEqual([
      ["r1", "superseded"],
      ["r2", "invalid_request"],
    ]);
  });

  it("deux connexions lisent indépendamment, chacune vers son émetteur", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.bin", Buffer.alloc(BYTES_PER_CHUNK * 2));
    const t1 = new RecordingDeliverableTransport();
    const t2 = new RecordingDeliverableTransport();
    t1.hold();
    s.read.execute("c1", request("a.bin", { requestId: "r1" }), t1);
    s.read.execute("c2", request("a.bin", { requestId: "r2" }), t2);
    await vi.waitFor(() => expect(t2.events).toHaveLength(2));
    expect(t1.events).toEqual([]);
    t1.open();
    await vi.waitFor(() => expect(t1.events).toHaveLength(2));
    expect(t1.events.every((e) => e.requestId === "r1")).toBe(true);
    expect(t2.events.every((e) => e.requestId === "r2")).toBe(true);
  });

  it("la fermeture de la connexion annule la lecture : plus aucun morceau, aucun échec", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.bin", Buffer.alloc(BYTES_PER_CHUNK * 3));
    const transport = new RecordingDeliverableTransport();
    transport.hold();
    s.read.execute("c1", request("a.bin"), transport);
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(1));
    s.read.release("c1");
    transport.open();
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(0));
    expect(transport.events).toEqual([]);
  });

  it("libérer une connexion sans lecture est sans effet", () => {
    const s = setup();
    expect(() => s.read.release("inconnue")).not.toThrow();
  });
});

describe("ReadDeliverable — journaux", () => {
  it("ne journalise ni contenu, ni chemin, ni dossier : seulement l'identifiant, la raison et la taille", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/docs/rapport-confidentiel.md", "contenu-secret-42");
    s.fs.addFile("/ws/projet/.env", "TOKEN=abc");
    await readAll(s, "docs/rapport-confidentiel.md");
    await readAll(s, ".env", { requestId: "r2" }, "c2");
    await readAll(s, "../x", { requestId: "r3" }, "c3");
    const logged = [...s.logger.infos, ...s.logger.errors].join("\n");
    expect(logged).toMatch(/r1/);
    expect(logged).toMatch(/sensitive/);
    expect(logged).toMatch(/17/);
    for (const forbidden of [
      "rapport-confidentiel",
      "contenu-secret",
      "projet",
      ".env",
      "TOKEN",
      "docs",
    ]) {
      expect(logged).not.toContain(forbidden);
    }
  });
});

describe("ReadDeliverable — dossier de travail sensible", () => {
  it.each([
    ["repo/.git", "config"],
    ["x/.aws", "credentials"],
  ])("refuse %s + %s (sensitive)", async (workingDirectory, file) => {
    const s = setup();
    s.fs.addFile(`/ws/${workingDirectory}/${file}`, "secret");
    const events = await readAll(s, file, { workingDirectory });
    expect(failureOf(events).reason).toBe("sensitive");
  });
});
