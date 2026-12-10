import { DELIVERABLE_REQUEST_ID_PATTERN } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { err, ok } from "../domain/result";
import { BridgeDeliverableAccess } from "./bridge-deliverable-access";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
}

const location = { workingDirectory: "/work/site", path: "docs/plan.md" };
const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const chunk = (requestId: string, seq: number, total: number, bytes: number, data: string) => ({
  type: "deliverable.chunk",
  requestId,
  seq,
  total,
  bytes,
  data,
});

describe("BridgeDeliverableAccess", () => {
  let channel: FakeChannel;
  let access: BridgeDeliverableAccess;
  let counter: number;

  beforeEach(() => {
    vi.useFakeTimers();
    channel = new FakeChannel();
    counter = 0;
    access = new BridgeDeliverableAccess(channel, { newRequestId: () => `req-${++counter}` });
  });
  afterEach(() => vi.useRealTimers());

  const lastId = () => channel.posted.at(-1)?.requestId as string;

  describe("lecture", () => {
    it("envoie deliverable.read avec un identifiant conforme au protocole", () => {
      void access.read(location);
      expect(channel.posted).toEqual([
        { type: "deliverable.read", requestId: "req-1", ...location },
      ]);
      expect(lastId()).toMatch(DELIVERABLE_REQUEST_ID_PATTERN);
    });

    it("l'identifiant par défaut est un UUID accepté par le bridge", () => {
      const real = new BridgeDeliverableAccess(channel);
      void real.read(location);
      expect(lastId()).toMatch(DELIVERABLE_REQUEST_ID_PATTERN);
      expect(lastId().length).toBeGreaterThanOrEqual(32);
    });

    it("bridge non relié : not_linked sans rien envoyer", async () => {
      channel.open = false;
      expect(await access.read(location)).toEqual(err({ reason: "not_linked" }));
    });

    it("réassemble les morceaux dans l'ordre de seq, même reçus dans le désordre", async () => {
      const pending = access.read(location);
      const id = lastId();
      // Morceaux alignés sur 3 octets pour que chacun soit du base64 valide.
      channel.receive(chunk(id, 1, 2, 6, b64([4, 5, 6])));
      channel.receive(chunk(id, 0, 2, 6, b64([1, 2, 3])));
      expect(await pending).toEqual(ok(new Uint8Array([1, 2, 3, 4, 5, 6])));
    });

    it("fichier vide : un seul morceau vide", async () => {
      const pending = access.read(location);
      channel.receive(chunk(lastId(), 0, 1, 0, ""));
      expect(await pending).toEqual(ok(new Uint8Array(0)));
    });

    it("ignore les morceaux d'une autre demande et les messages rejoués", async () => {
      const pending = access.read(location);
      const id = lastId();
      channel.receive(chunk("autre", 0, 1, 3, b64([9, 9, 9])));
      channel.receive(chunk(id, 0, 1, 3, b64([9, 9, 9])), true);
      channel.receive(chunk(id, 0, 1, 3, b64([1, 2, 3])));
      expect(await pending).toEqual(ok(new Uint8Array([1, 2, 3])));
    });

    it("morceau en double : le premier est gardé", async () => {
      const pending = access.read(location);
      const id = lastId();
      channel.receive(chunk(id, 0, 2, 6, b64([1, 2, 3])));
      channel.receive(chunk(id, 0, 2, 6, b64([7, 7, 7])));
      channel.receive(chunk(id, 1, 2, 6, b64([4, 5, 6])));
      expect(await pending).toEqual(ok(new Uint8Array([1, 2, 3, 4, 5, 6])));
    });

    it.each([
      ["seq hors bornes", chunk("req-1", 2, 2, 3, b64([1, 2, 3]))],
      ["seq négatif", chunk("req-1", -1, 2, 3, b64([1, 2, 3]))],
      ["total nul", chunk("req-1", 0, 0, 3, b64([1, 2, 3]))],
      ["total démesuré", chunk("req-1", 0, 100_000, 3, b64([1, 2, 3]))],
      ["base64 invalide", chunk("req-1", 0, 1, 3, "%%%%")],
      ["taille annoncée fausse", chunk("req-1", 0, 1, 4, b64([1, 2, 3]))],
      ["taille démesurée", chunk("req-1", 0, 1, 999_999_999, b64([1, 2, 3]))],
      ["data qui n'est pas du texte", { ...chunk("req-1", 0, 1, 3, ""), data: 12 }],
    ])("contenu incohérent (%s) : corrupted", async (_name, message) => {
      const pending = access.read(location);
      channel.receive(message as ChannelMessage);
      expect(await pending).toEqual(err({ reason: "corrupted" }));
    });

    it("total qui change d'un morceau à l'autre : corrupted", async () => {
      const pending = access.read(location);
      channel.receive(chunk("req-1", 0, 2, 6, b64([1, 2, 3])));
      channel.receive(chunk("req-1", 1, 3, 6, b64([4, 5, 6])));
      expect(await pending).toEqual(err({ reason: "corrupted" }));
    });

    it("deliverable.failed : la raison du bridge, avec la taille si connue", async () => {
      const pending = access.read(location);
      channel.receive({
        type: "deliverable.failed",
        requestId: lastId(),
        reason: "too_large",
        bytes: 30_000_000,
      });
      expect(await pending).toEqual(err({ reason: "too_large", bytes: 30_000_000 }));
    });

    it.each([
      "not_found",
      "outside_project",
      "sensitive",
      "not_a_file",
      "unreadable",
      "superseded",
    ])("deliverable.failed %s", async (reason) => {
      const pending = access.read(location);
      channel.receive({ type: "deliverable.failed", requestId: lastId(), reason });
      expect(await pending).toEqual(err({ reason }));
    });

    it("raison inconnue du bridge : unreadable", async () => {
      const pending = access.read(location);
      channel.receive({ type: "deliverable.failed", requestId: lastId(), reason: "dragons" });
      expect(await pending).toEqual(err({ reason: "unreadable" }));
    });

    it("pas de réponse : timeout, et plus rien n'est écouté ensuite", async () => {
      const pending = access.read(location);
      const id = lastId();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await pending).toEqual(err({ reason: "timeout" }));
      channel.receive(chunk(id, 0, 1, 3, b64([1, 2, 3])));
    });

    it("le délai est relancé à chaque morceau reçu", async () => {
      const pending = access.read(location);
      const id = lastId();
      await vi.advanceTimersByTimeAsync(40_000);
      channel.receive(chunk(id, 0, 2, 6, b64([1, 2, 3])));
      await vi.advanceTimersByTimeAsync(40_000);
      channel.receive(chunk(id, 1, 2, 6, b64([4, 5, 6])));
      expect(await pending).toEqual(ok(new Uint8Array([1, 2, 3, 4, 5, 6])));
    });

    it("une nouvelle lecture remplace la précédente : superseded", async () => {
      const first = access.read(location);
      const second = access.read({ ...location, path: "docs/autre.md" });
      expect(await first).toEqual(err({ reason: "superseded" }));
      channel.receive(chunk("req-2", 0, 1, 3, b64([1, 2, 3])));
      expect(await second).toEqual(ok(new Uint8Array([1, 2, 3])));
    });

    it("perte du lien : not_linked", async () => {
      const pending = access.read(location);
      channel.unlink();
      expect(await pending).toEqual(err({ reason: "not_linked" }));
    });
  });

  describe("lecture compilée et progression (#153)", () => {
    it("la lecture compilée envoie mode: compiled ; la lecture brute n'envoie jamais mode", () => {
      void access.read(location, { mode: "compiled" });
      expect(channel.posted.at(-1)).toEqual({
        type: "deliverable.read",
        requestId: "req-1",
        ...location,
        mode: "compiled",
      });
      void access.read(location, { mode: "raw" });
      expect(channel.posted.at(-1)).not.toHaveProperty("mode");
      void access.read(location);
      expect(channel.posted.at(-1)).not.toHaveProperty("mode");
    });

    it("unsupported_import : le module est gardé, texte brut sans caractère de contrôle", async () => {
      const pending = access.read(location, { mode: "compiled" });
      channel.receive({
        type: "deliverable.failed",
        requestId: lastId(),
        reason: "unsupported_import",
        module: "ax\u0000i\nos",
      });
      expect(await pending).toEqual(err({ reason: "unsupported_import", module: "axios" }));
    });

    it("compile_error : le message est gardé", async () => {
      const pending = access.read(location, { mode: "compiled" });
      channel.receive({
        type: "deliverable.failed",
        requestId: lastId(),
        reason: "compile_error",
        message: "ligne 12, colonne 5 : Expected \"}\"",
      });
      expect(await pending).toEqual(
        err({ reason: "compile_error", message: 'ligne 12, colonne 5 : Expected "}"' }),
      );
    });

    it.each([
      ["trop long", "x".repeat(215)],
      ["pas du texte", 42],
      ["vide", ""],
    ])("module %s : la raison est gardée, le module est écarté", async (_name, module) => {
      const pending = access.read(location, { mode: "compiled" });
      channel.receive({
        type: "deliverable.failed",
        requestId: lastId(),
        reason: "unsupported_import",
        module,
      });
      expect(await pending).toEqual(err({ reason: "unsupported_import" }));
    });

    it("message de compilation de plus de 500 caractères : écarté", async () => {
      const pending = access.read(location, { mode: "compiled" });
      channel.receive({
        type: "deliverable.failed",
        requestId: lastId(),
        reason: "compile_error",
        message: "x".repeat(501),
      });
      expect(await pending).toEqual(err({ reason: "compile_error" }));
    });

    it("unsupported_import et compile_error n'ont de sens que pour une lecture compilée : unreadable", async () => {
      const pending = access.read(location);
      channel.receive({
        type: "deliverable.failed",
        requestId: lastId(),
        reason: "compile_error",
        message: "m",
      });
      expect(await pending).toEqual(err({ reason: "unreadable" }));
    });

    it("un bundle compilé de plus de 5 Mio est corrompu", async () => {
      const pending = access.read(location, { mode: "compiled" });
      channel.receive(chunk(lastId(), 0, 1, 5 * 1024 * 1024 + 1, b64([1, 2, 3])));
      expect(await pending).toEqual(err({ reason: "corrupted" }));
    });

    it("signale la progression d'après le nombre de morceaux reçus sur total", async () => {
      const progress: number[] = [];
      const pending = access.read(location, { onProgress: (fraction) => progress.push(fraction) });
      const id = lastId();
      channel.receive(chunk(id, 1, 4, 12, b64([4, 5, 6])));
      channel.receive(chunk(id, 0, 4, 12, b64([1, 2, 3])));
      channel.receive(chunk(id, 0, 4, 12, b64([1, 2, 3])));
      channel.receive(chunk(id, 2, 4, 12, b64([7, 8, 9])));
      channel.receive(chunk(id, 3, 4, 12, b64([10, 11, 12])));
      await pending;
      expect(progress).toEqual([0.25, 0.5, 0.75, 1]);
    });
  });

  describe("révélation", () => {
    it("envoie deliverable.reveal et attend deliverable.revealed", async () => {
      const pending = access.reveal(location);
      expect(channel.posted).toEqual([
        { type: "deliverable.reveal", requestId: "req-1", ...location },
      ]);
      channel.receive({ type: "deliverable.revealed", requestId: "req-1" });
      expect(await pending).toEqual(ok(undefined));
    });

    it("échec : la raison du bridge", async () => {
      const pending = access.reveal(location);
      channel.receive({
        type: "deliverable.failed",
        requestId: "req-1",
        reason: "reveal_unavailable",
      });
      expect(await pending).toEqual(err({ reason: "reveal_unavailable" }));
    });

    it("bridge non relié : not_linked", async () => {
      channel.open = false;
      expect(await access.reveal(location)).toEqual(err({ reason: "not_linked" }));
    });

    it("pas de réponse : timeout", async () => {
      const pending = access.reveal(location);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await pending).toEqual(err({ reason: "timeout" }));
    });

    it("une révélation n'interrompt pas une lecture en cours", async () => {
      const read = access.read(location);
      const reveal = access.reveal(location);
      channel.receive({ type: "deliverable.revealed", requestId: "req-2" });
      channel.receive(chunk("req-1", 0, 1, 3, b64([1, 2, 3])));
      expect(await reveal).toEqual(ok(undefined));
      expect(await read).toEqual(ok(new Uint8Array([1, 2, 3])));
    });
  });
});
