import { MAX_DELIVERABLE_READ_BYTES } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { err, ok } from "../domain/result";
import type { Result } from "../domain/result";
import type {
  DeliverableAccess,
  DeliverableAccessError,
  DeliverableLocation,
} from "./deliverable-access";
import { ReadDeliverable, RevealDeliverable } from "./read-deliverable";

class FakeAccess implements DeliverableAccess {
  readonly reads: DeliverableLocation[] = [];
  readonly reveals: DeliverableLocation[] = [];
  readResult: Result<Uint8Array, DeliverableAccessError> = ok(new Uint8Array([1, 2, 3]));
  revealResult: Result<void, DeliverableAccessError> = ok(undefined);
  read(location: DeliverableLocation) {
    this.reads.push(location);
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
