import {
  DELIVERABLE_CHUNK_DATA_LENGTH,
  MAX_COMPILE_ERROR_LENGTH,
  MAX_COMPILED_COMPONENT_BYTES,
  MAX_IMPORT_SPECIFIER_LENGTH,
  MAX_REACT_COMPONENT_SOURCE_BYTES,
} from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceEvent } from "../domain/workspace/events";
import { FakeComponentCompiler } from "../testing/fake-component-compiler";
import { RecordingDeliverableTransport } from "../testing/fake-deliverable-ports";
import { FakeLogger } from "../testing/fake-logger";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { ReadDeliverable } from "./read-deliverable";

/** Laisse se dérouler les suites de promesses en attente (sans minuterie). */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
}

const BYTES_PER_CHUNK = (DELIVERABLE_CHUNK_DATA_LENGTH / 4) * 3;

function setup() {
  const fs = new InMemoryWorkspaceFileSystem().addDir("/ws/projet");
  const logger = new FakeLogger();
  const compiler = new FakeComponentCompiler();
  const read = new ReadDeliverable({ fs, workspaceRoot: "/ws", logger, compiler });
  return { fs, logger, compiler, read };
}

const request = (path: string, over: Record<string, unknown> = {}) => ({
  requestId: "r1",
  workingDirectory: "projet",
  path,
  mode: "compiled" as const,
  ...over,
});

async function run(s: ReturnType<typeof setup>, path: string, over = {}, conn = "c1") {
  const transport = new RecordingDeliverableTransport();
  s.read.execute(conn, request(path, over), transport);
  await vi.waitFor(() => {
    const last = transport.events.at(-1);
    expect(last).toBeDefined();
    expect(
      last!.kind === "DeliverableAccessFailed" ||
        (last!.kind === "DeliverableChunkSent" && last!.seq === last!.total - 1),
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

describe("ReadDeliverable — lecture compilée (#153)", () => {
  it("compile la source du fichier et renvoie le bundle en morceaux", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/Carte.tsx", "export default () => null");
    s.compiler.outcome = { ok: true, bundle: "(()=>{})();" };
    const events = await run(s, "Carte.tsx");
    expect(s.compiler.inputs).toHaveLength(1);
    expect(s.compiler.inputs[0]).toMatchObject({
      source: "export default () => null",
      language: "tsx",
    });
    expect(events).toEqual([
      {
        kind: "DeliverableChunkSent",
        requestId: "r1",
        seq: 0,
        total: 1,
        bytes: 11,
        data: Buffer.from("(()=>{})();").toString("base64"),
      },
    ]);
  });

  it("jsx : langage jsx ; bundle volumineux : même découpage que la lecture brute", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.jsx", "x");
    const bundle = "a".repeat(BYTES_PER_CHUNK * 2 + 5);
    s.compiler.outcome = { ok: true, bundle };
    const events = await run(s, "a.jsx");
    expect(s.compiler.inputs[0]!.language).toBe("jsx");
    expect(events.map((e) => (e as { seq: number }).seq)).toEqual([0, 1, 2]);
    expect(events.every((e) => (e as { bytes: number }).bytes === bundle.length)).toBe(true);
    const joined = Buffer.concat(
      events.map((e) => Buffer.from((e as { data: string }).data, "base64")),
    );
    expect(joined.toString()).toBe(bundle);
  });

  it("attend la contre-pression avant chaque morceau", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.tsx", "x");
    s.compiler.outcome = { ok: true, bundle: "a".repeat(BYTES_PER_CHUNK + 1) };
    const transport = new RecordingDeliverableTransport();
    transport.hold();
    s.read.execute("c1", request("a.tsx"), transport);
    await vi.waitFor(() => expect(transport.pendingDrains).toBe(1));
    expect(transport.events).toEqual([]);
    transport.open();
    await vi.waitFor(() => expect(transport.events).toHaveLength(2));
  });

  it("mode raw explicite : lecture brute, le compilateur n'est pas appelé", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.tsx", "source");
    const events = await run(s, "a.tsx", { mode: "raw" });
    expect(s.compiler.inputs).toEqual([]);
    expect(events[0]).toMatchObject({ bytes: 6, data: Buffer.from("source").toString("base64") });
  });

  it("mode invalide : invalid_request, aucun accès au disque", async () => {
    const s = setup();
    s.fs.addFile("/ws/projet/a.tsx", "x");
    expect(failureOf(await run(s, "a.tsx", { mode: "invalid" })).reason).toBe("invalid_request");
    expect(s.fs.reads).toEqual([]);
    expect(s.compiler.inputs).toEqual([]);
  });

  it.each(["a.md", "a.ts", "a.js", "a.html", "a"])(
    "extension hors jsx/tsx (%s) : invalid_request sans lecture",
    async (path) => {
      const s = setup();
      s.fs.addFile(`/ws/projet/${path}`, "x");
      expect(failureOf(await run(s, path)).reason).toBe("invalid_request");
      expect(s.fs.reads).toEqual([]);
      expect(s.compiler.inputs).toEqual([]);
    },
  );

  it("sans compilateur configuré : unreadable", async () => {
    const fs = new InMemoryWorkspaceFileSystem()
      .addDir("/ws/projet")
      .addFile("/ws/projet/a.tsx", "x");
    const read = new ReadDeliverable({ fs, workspaceRoot: "/ws", logger: new FakeLogger() });
    const transport = new RecordingDeliverableTransport();
    read.execute("c1", request("a.tsx"), transport);
    await vi.waitFor(() => expect(transport.events).toHaveLength(1));
    expect(failureOf(transport.events).reason).toBe("unreadable");
  });

  describe("confinement identique à la lecture brute", () => {
    it.each([
      ["../autre/a.tsx", "invalid_request"],
      ["/etc/a.tsx", "invalid_request"],
      ["absent.tsx", "not_found"],
    ])("%s : %s", async (path, reason) => {
      const s = setup();
      expect(failureOf(await run(s, path)).reason).toBe(reason);
      expect(s.compiler.inputs).toEqual([]);
    });

    it("lien vers l'extérieur : outside_project", async () => {
      const s = setup();
      s.fs.addFile("/etc/a.tsx", "x").addLink("/ws/projet/a.tsx", "/etc/a.tsx");
      expect(failureOf(await run(s, "a.tsx")).reason).toBe("outside_project");
      expect(s.compiler.inputs).toEqual([]);
    });

    it("fichier sensible : sensitive, jamais lu ni compilé", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/.env/a.tsx", "SECRET").addFile("/ws/projet/id_rsa.tsx", "x");
      s.fs.addFile("/ws/projet/.env.tsx", "x");
      expect(failureOf(await run(s, ".env/a.tsx")).reason).toBe("sensitive");
      expect(failureOf(await run(s, ".env.tsx", { requestId: "r2" }, "c2")).reason).toBe(
        "sensitive",
      );
      expect(s.fs.reads).toEqual([]);
      expect(s.compiler.inputs).toEqual([]);
    });

    it("un dossier n'est pas un fichier : not_a_file", async () => {
      const s = setup();
      s.fs.addDir("/ws/projet/dossier.tsx");
      expect(failureOf(await run(s, "dossier.tsx")).reason).toBe("not_a_file");
    });
  });

  describe("bornes", () => {
    it("source de MAX_REACT_COMPONENT_SOURCE_BYTES : compilée", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", Buffer.alloc(MAX_REACT_COMPONENT_SOURCE_BYTES, "a"));
      const events = await run(s, "a.tsx");
      expect(events[0]!.kind).toBe("DeliverableChunkSent");
    });

    it("source trop grande : too_large avec la taille de la source, sans compiler", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", Buffer.alloc(MAX_REACT_COMPONENT_SOURCE_BYTES + 1, "a"));
      expect(failureOf(await run(s, "a.tsx"))).toEqual({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "too_large",
        bytes: MAX_REACT_COMPONENT_SOURCE_BYTES + 1,
      });
      expect(s.compiler.inputs).toEqual([]);
    });

    it("bundle de MAX_COMPILED_COMPONENT_BYTES : envoyé", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.outcome = { ok: true, bundle: "a".repeat(MAX_COMPILED_COMPONENT_BYTES) };
      const events = await run(s, "a.tsx");
      expect(events.at(-1)).toMatchObject({
        kind: "DeliverableChunkSent",
        bytes: MAX_COMPILED_COMPONENT_BYTES,
      });
    });

    it("bundle trop grand : too_large avec la taille du bundle", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.outcome = { ok: true, bundle: "a".repeat(MAX_COMPILED_COMPONENT_BYTES + 1) };
      expect(failureOf(await run(s, "a.tsx"))).toEqual({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "too_large",
        bytes: MAX_COMPILED_COMPONENT_BYTES + 1,
      });
    });

    it("la taille du bundle est comptée en octets UTF-8", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.outcome = { ok: true, bundle: "é".repeat(MAX_COMPILED_COMPONENT_BYTES / 2 + 1) };
      expect(failureOf(await run(s, "a.tsx"))).toMatchObject({
        reason: "too_large",
        bytes: MAX_COMPILED_COMPONENT_BYTES + 2,
      });
    });
  });

  describe("contrôle du bundle", () => {
    it.each(["</script", "</SCRIPT>", "</ScRipt >", "<!--"])(
      "%s : compile_error, aucun octet envoyé",
      async (text) => {
        const s = setup();
        s.fs.addFile("/ws/projet/a.tsx", "x");
        s.compiler.outcome = { ok: true, bundle: `var a="${text}";` };
        const event = failureOf(await run(s, "a.tsx"));
        expect(event.reason).toBe("compile_error");
        expect(event.message).toBeTruthy();
        expect(event.message).not.toContain(text);
      },
    );
  });

  describe("erreurs du compilateur", () => {
    it("unsupported_import : spécificateur neutralisé et coupé", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.outcome = {
        ok: false,
        reason: "unsupported_import",
        module: "a\nb" + "c".repeat(400),
      };
      const event = failureOf(await run(s, "a.tsx"));
      expect(event.reason).toBe("unsupported_import");
      expect(event.module).toBe(("a�b" + "c".repeat(400)).slice(0, MAX_IMPORT_SPECIFIER_LENGTH));
      expect(event).not.toHaveProperty("message");
    });

    it("compile_error : message coupé et sans caractère de contrôle", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.outcome = {
        ok: false,
        reason: "compile_error",
        message: "ligne 1, colonne 1 : a\nb" + "z".repeat(900),
      };
      const event = failureOf(await run(s, "a.tsx"));
      expect(event.reason).toBe("compile_error");
      expect(event.message).toHaveLength(MAX_COMPILE_ERROR_LENGTH);
      expect(event.message!.startsWith("ligne 1, colonne 1 : a b")).toBe(true);
      expect(event).not.toHaveProperty("module");
    });
  });

  describe("cycle de vie", () => {
    it("une nouvelle lecture pendant la compilation : superseded, annulation, rien d'envoyé pour l'ancienne", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x").addFile("/ws/projet/b.md", "bravo");
      s.compiler.hold();
      const transport = new RecordingDeliverableTransport();
      s.read.execute("c1", request("a.tsx", { requestId: "r1" }), transport);
      await vi.waitFor(() => expect(s.compiler.pending).toBe(1));
      const signal = s.compiler.inputs[0]!.signal;
      expect(signal.aborted).toBe(false);
      s.read.execute("c1", request("b.md", { requestId: "r2", mode: "raw" }), transport);
      expect(signal.aborted).toBe(true);
      expect(transport.events[0]).toEqual({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "superseded",
      });
      s.compiler.releaseAll();
      await vi.waitFor(() => expect(transport.events).toHaveLength(2));
      await flushMicrotasks();
      expect(transport.events.filter((e) => e.requestId === "r1")).toHaveLength(1);
      expect(transport.events[1]).toMatchObject({ requestId: "r2", kind: "DeliverableChunkSent" });
    });

    it("fermeture de la connexion : annulation, rien n'est envoyé", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.hold();
      const transport = new RecordingDeliverableTransport();
      s.read.execute("c1", request("a.tsx"), transport);
      await vi.waitFor(() => expect(s.compiler.pending).toBe(1));
      s.read.release("c1");
      expect(s.compiler.inputs[0]!.signal.aborted).toBe(true);
      s.compiler.releaseAll();
      await flushMicrotasks();
      expect(transport.events).toEqual([]);
    });

    it("compilateur qui lève : unreadable, sans fuite du message", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      s.compiler.compile = () => Promise.reject(new Error("/home/louis/secret"));
      const event = failureOf(await run(s, "a.tsx"));
      expect(event).toEqual({
        kind: "DeliverableAccessFailed",
        requestId: "r1",
        reason: "unreadable",
      });
    });

    it("un résultat sans nouvelle lecture libère la connexion : la lecture suivante n'est pas supersedée", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/a.tsx", "x");
      const transport = new RecordingDeliverableTransport();
      s.read.execute("c1", request("a.tsx", { requestId: "r1" }), transport);
      await vi.waitFor(() => expect(transport.events).toHaveLength(1));
      await flushMicrotasks();
      s.read.execute("c1", request("a.tsx", { requestId: "r2" }), transport);
      await vi.waitFor(() => expect(transport.events).toHaveLength(2));
      expect(transport.events.some((e) => e.kind === "DeliverableAccessFailed")).toBe(false);
    });
  });

  describe("journaux", () => {
    it("ni source, ni chemin, ni bundle, ni message d'erreur", async () => {
      const s = setup();
      s.fs.addFile("/ws/projet/SecretDir/Confidentiel.tsx", "const MOT_DE_PASSE = 'hunter2'");
      s.compiler.outcome = { ok: true, bundle: "BUNDLE_SECRET" };
      await run(s, "SecretDir/Confidentiel.tsx");
      s.compiler.outcome = { ok: false, reason: "compile_error", message: "MESSAGE_SECRET" };
      await run(s, "SecretDir/Confidentiel.tsx", { requestId: "r2" }, "c2");
      s.compiler.outcome = { ok: false, reason: "unsupported_import", module: "MODULE_SECRET" };
      await run(s, "SecretDir/Confidentiel.tsx", { requestId: "r3" }, "c3");
      const logged = [...s.logger.infos, ...s.logger.errors].join("\n");
      for (const secret of [
        "hunter2",
        "SecretDir",
        "Confidentiel",
        "BUNDLE_SECRET",
        "MESSAGE_SECRET",
        "MODULE_SECRET",
      ]) {
        expect(logged).not.toContain(secret);
      }
      expect(logged).toContain("r1");
    });
  });
});
