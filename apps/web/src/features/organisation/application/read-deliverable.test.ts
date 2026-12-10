import { MAX_DELIVERABLE_READ_BYTES } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { err, ok } from "../domain/result";
import type { Result } from "../domain/result";
import type {
  DeliverableAccess,
  DeliverableAccessError,
  DeliverableLocation,
  DeliverableReadOptions,
} from "./deliverable-access";
import { ReadDeliverable, RevealDeliverable } from "./read-deliverable";

class FakeAccess implements DeliverableAccess {
  readonly reads: DeliverableLocation[] = [];
  readonly options: (DeliverableReadOptions | undefined)[] = [];
  /** Résultats successifs d'une lecture compilée ; sinon `readResult`. */
  compiledResult: Result<Uint8Array, DeliverableAccessError> | null = null;
  readonly reveals: DeliverableLocation[] = [];
  readResult: Result<Uint8Array, DeliverableAccessError> = ok(new Uint8Array([1, 2, 3]));
  revealResult: Result<void, DeliverableAccessError> = ok(undefined);
  read(location: DeliverableLocation, options?: DeliverableReadOptions) {
    this.reads.push(location);
    this.options.push(options);
    if (options?.mode === "compiled" && this.compiledResult) {
      return Promise.resolve(this.compiledResult);
    }
    return Promise.resolve(this.readResult);
  }
  reveal(location: DeliverableLocation) {
    this.reveals.push(location);
    return Promise.resolve(this.revealResult);
  }
}

const deliverable = (override: Partial<{ path: string; bytes: number }> = {}) => ({
  workingDirectory: "/work/site",
  path: "docs/plan.md",
  bytes: 3,
  ...override,
});

describe("ReadDeliverable", () => {
  it("lit le contenu et lui donne le type et le MIME de la table, jamais du contenu", async () => {
    const access = new FakeAccess();
    const result = await new ReadDeliverable(access).execute(deliverable());
    expect(access.reads).toEqual([{ workingDirectory: "/work/site", path: "docs/plan.md" }]);
    expect(result).toEqual(
      ok({ kind: "markdown", mime: "text/markdown", data: new Uint8Array([1, 2, 3]) }),
    );
  });

  it("un fichier connu comme trop gros n'est même pas demandé au bridge", async () => {
    const access = new FakeAccess();
    const bytes = MAX_DELIVERABLE_READ_BYTES + 1;
    const result = await new ReadDeliverable(access).execute(deliverable({ bytes }));
    expect(result).toEqual(err({ reason: "too_large", bytes }));
    expect(access.reads).toEqual([]);
  });

  it("un fichier sensible n'est jamais demandé", async () => {
    const access = new FakeAccess();
    const result = await new ReadDeliverable(access).execute(deliverable({ path: "app/.env" }));
    expect(result).toEqual(err({ reason: "sensitive" }));
    expect(access.reads).toEqual([]);
  });

  it("relaie l'échec du bridge tel quel", async () => {
    const access = new FakeAccess();
    access.readResult = err({ reason: "not_found" });
    const result = await new ReadDeliverable(access).execute(deliverable());
    expect(result).toEqual(err({ reason: "not_found" }));
  });
});

const text = (value: string) => new TextEncoder().encode(value);

describe("ReadDeliverable : composants React compilés (#153)", () => {
  const component = (override: Partial<{ path: string; bytes: number }> = {}) =>
    deliverable({ path: "src/App.tsx", bytes: 40, ...override });

  it("protocole 15 et extension tsx : lit la source, puis le bundle compilé", async () => {
    const access = new FakeAccess();
    access.readResult = ok(text("export default () => null"));
    access.compiledResult = ok(text("(()=>{})();"));
    const result = await new ReadDeliverable(access).execute(component(), { protocolVersion: 15 });
    expect(access.options.map((options) => options?.mode)).toEqual([undefined, "compiled"]);
    expect(result).toEqual(
      ok({
        kind: "code",
        mime: "text/plain",
        data: text("export default () => null"),
        component: { status: "compiled", bundle: "(()=>{})();" },
      }),
    );
  });

  it.each([14, 12, null, undefined])(
    "protocole %s : jamais de lecture compilée (un bridge v14 renverrait la source)",
    async (protocolVersion) => {
      const access = new FakeAccess();
      const result = await new ReadDeliverable(access).execute(component(), {
        protocolVersion: protocolVersion as number | null | undefined,
      });
      expect(access.reads).toHaveLength(1);
      expect(result.ok && result.value.component).toBeUndefined();
    },
  );

  it("une autre extension (js, md) : jamais de lecture compilée, même en protocole 15", async () => {
    const access = new FakeAccess();
    await new ReadDeliverable(access).execute(component({ path: "a.js" }), { protocolVersion: 15 });
    await new ReadDeliverable(access).execute(deliverable(), { protocolVersion: 15 });
    expect(access.options.every((options) => options?.mode === undefined)).toBe(true);
  });

  it("l'échec de la compilation est gardé : la source reste lisible", async () => {
    const access = new FakeAccess();
    access.compiledResult = err({ reason: "unsupported_import", module: "axios" });
    const result = await new ReadDeliverable(access).execute(component(), { protocolVersion: 15 });
    expect(result).toMatchObject({
      ok: true,
      value: {
        data: new Uint8Array([1, 2, 3]),
        component: { status: "failed", error: { reason: "unsupported_import", module: "axios" } },
      },
    });
  });

  it.each(["</script>", "</SCRIPT >", "<!-- x", "a</ScRiPt"])(
    "un bundle contenant %s est corrompu, jamais injecté",
    async (danger) => {
      const access = new FakeAccess();
      access.compiledResult = ok(text(`var a = 1; ${danger} var b;`));
      const result = await new ReadDeliverable(access).execute(component(), {
        protocolVersion: 15,
      });
      expect(result).toMatchObject({
        ok: true,
        value: { component: { status: "failed", error: { reason: "corrupted" } } },
      });
    },
  );

  it("un bundle qui n'est pas de l'UTF-8 valide est corrompu", async () => {
    const access = new FakeAccess();
    access.compiledResult = ok(new Uint8Array([0xff, 0xfe, 0x41]));
    const result = await new ReadDeliverable(access).execute(component(), { protocolVersion: 15 });
    expect(result).toMatchObject({
      ok: true,
      value: { component: { status: "failed", error: { reason: "corrupted" } } },
    });
  });

  it("si la lecture de la source échoue, l'échec est renvoyé sans compiler", async () => {
    const access = new FakeAccess();
    access.readResult = err({ reason: "not_found" });
    const result = await new ReadDeliverable(access).execute(component(), { protocolVersion: 15 });
    expect(result).toEqual(err({ reason: "not_found" }));
    expect(access.reads).toHaveLength(1);
  });

  it("signale la compilation, puis transmet la progression de la lecture du bundle", async () => {
    const access = new FakeAccess();
    const events: string[] = [];
    const onProgress = () => events.push("progress");
    access.compiledResult = ok(text("(()=>{})();"));
    await new ReadDeliverable(access).execute(component(), {
      protocolVersion: 15,
      onProgress,
      onCompiling: () => events.push("compiling"),
    });
    expect(events).toEqual(["compiling"]);
    expect(access.options[0]?.onProgress).toBe(onProgress);
    expect(access.options[1]?.onProgress).toBe(onProgress);
    expect(access.options[1]?.mode).toBe("compiled");
  });

  it("sans compilation (autre extension), onCompiling n'est jamais appelé", async () => {
    const access = new FakeAccess();
    const events: string[] = [];
    await new ReadDeliverable(access).execute(deliverable(), {
      protocolVersion: 15,
      onCompiling: () => events.push("compiling"),
    });
    expect(events).toEqual([]);
  });

  it("transmet la progression de la lecture au port", async () => {
    const access = new FakeAccess();
    const onProgress = () => undefined;
    await new ReadDeliverable(access).execute(deliverable(), { onProgress });
    expect(access.options[0]?.onProgress).toBe(onProgress);
  });
});

describe("RevealDeliverable", () => {
  it("demande au bridge d'ouvrir le dossier du fichier", async () => {
    const access = new FakeAccess();
    const result = await new RevealDeliverable(access).execute(deliverable());
    expect(result).toEqual(ok(undefined));
    expect(access.reveals).toEqual([{ workingDirectory: "/work/site", path: "docs/plan.md" }]);
  });

  it("un fichier sensible n'est pas révélé", async () => {
    const access = new FakeAccess();
    const result = await new RevealDeliverable(access).execute(
      deliverable({ path: ".git/config" }),
    );
    expect(result).toEqual(err({ reason: "sensitive" }));
    expect(access.reveals).toEqual([]);
  });

  it("relaie l'échec du bridge", async () => {
    const access = new FakeAccess();
    access.revealResult = err({ reason: "reveal_unavailable" });
    expect(await new RevealDeliverable(access).execute(deliverable())).toEqual(
      err({ reason: "reveal_unavailable" }),
    );
  });
});
