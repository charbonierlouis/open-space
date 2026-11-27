import { MAX_LISTED_PROJECTS } from "@open-space/shared/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import type { ProjectListing } from "../application/project-catalogue";
import {
  BridgeProjectCatalogue,
  PROJECT_LIST_TIMEOUT_MS,
  type ChannelLike,
  type ChannelMessage,
} from "./bridge-project-catalogue";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  readonly listeners = new Set<(signal: Signal) => void>();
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
    for (const l of [...this.listeners])
      l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of [...this.listeners]) l({ type: "unlinked" });
  }
}

const listed = (projects: unknown, truncated: unknown = false): ChannelMessage => ({
  type: "projects.listed",
  projects: projects as never,
  truncated,
});
const named = (...names: unknown[]) => names.map((name) => ({ name }));

describe("BridgeProjectCatalogue", () => {
  let channel: FakeChannel;
  let scheduler: ManualScheduler;
  let catalogue: BridgeProjectCatalogue;

  beforeEach(() => {
    channel = new FakeChannel();
    scheduler = new ManualScheduler();
    catalogue = new BridgeProjectCatalogue(channel, scheduler);
  });

  /** Demande la liste et renvoie la promesse, sans l'attendre. */
  const ask = (): Promise<ProjectListing> => catalogue.list();

  it("envoie projects.list et rend les noms de projects.listed", async () => {
    const result = ask();
    expect(channel.posted).toEqual([{ type: "projects.list" }]);
    channel.receive(listed(named("alpha", "beta")));
    await expect(result).resolves.toEqual({
      status: "listed",
      names: ["alpha", "beta"],
      truncated: false,
    });
  });

  it("transmet l'indicateur de troncature", async () => {
    const result = ask();
    channel.receive(listed(named("alpha"), true));
    await expect(result).resolves.toEqual({ status: "listed", names: ["alpha"], truncated: true });
  });

  it("une liste vide est une liste (pas une indisponibilité)", async () => {
    const result = ask();
    channel.receive(listed([]));
    await expect(result).resolves.toEqual({ status: "listed", names: [], truncated: false });
  });

  it("ignore les autres messages, puis se désabonne après la réponse", async () => {
    const result = ask();
    channel.receive({ type: "bridge.snapshot" });
    channel.receive({ type: "agent.status" });
    expect(channel.listeners.size).toBe(1);
    channel.receive(listed(named("alpha")));
    await result;
    expect(channel.listeners.size).toBe(0);
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("ignore un message rejoué", async () => {
    const result = ask();
    channel.receive(listed(named("ancien")), true);
    channel.receive(listed(named("frais")));
    await expect(result).resolves.toMatchObject({ names: ["frais"] });
  });

  describe("revalidation des noms (jamais supposés conformes)", () => {
    it.each([
      ["non textuel", 42],
      ["vide", ""],
      ["blanc", "   "],
      ["avec espace de bord", " alpha"],
      ["chemin absolu", "/etc"],
      ["racine utilisateur", "~"],
      ["remontée", ".."],
      ["point", "."],
      ["sous-dossier", "a/b"],
      ["antislash", "a\\b"],
      ["caractère de contrôle", "a\u0007b"],
      ["lecteur Windows", "C:projet"],
      [".git", ".git"],
      ["trop long", "a".repeat(256)],
      ["caché (point initial)", ".secret"],
      ["caractère de contrôle C1", "a\u0085b"],
      ["DEL", "a\u007fb"],
      ["marque de direction U+200E", "a\u200eb"],
      ["marque de direction U+200F", "a\u200fb"],
      ["formatage bidirectionnel U+202E", "a\u202eb"],
      ["formatage bidirectionnel U+202A", "a\u202ab"],
      ["isolat bidirectionnel U+2066", "a\u2066b"],
      ["isolat bidirectionnel U+2069", "a\u2069b"],
    ])("écarte un nom %s", async (_label, name) => {
      const result = ask();
      channel.receive(listed(named("ok", name, "bon")));
      await expect(result).resolves.toMatchObject({ names: ["ok", "bon"] });
    });

    it("écarte les entrées qui ne sont pas des objets à nom", async () => {
      const result = ask();
      channel.receive(listed(["alpha", null, 3, { nom: "x" }, { name: "beta" }]));
      await expect(result).resolves.toMatchObject({ names: ["beta"] });
    });

    it("accepte un nom de 255 caractères", async () => {
      const name = "a".repeat(255);
      const result = ask();
      channel.receive(listed(named(name)));
      await expect(result).resolves.toMatchObject({ names: [name] });
    });

    it("retire les doublons", async () => {
      const result = ask();
      channel.receive(listed(named("a", "a", "b")));
      await expect(result).resolves.toMatchObject({ names: ["a", "b"] });
    });
  });

  it("borne la liste à MAX_LISTED_PROJECTS et signale la coupure", async () => {
    const names = Array.from({ length: MAX_LISTED_PROJECTS + 50 }, (_, i) => `p${i}`);
    const result = ask();
    channel.receive(listed(named(...names), false));
    const listing = await result;
    expect(listing).toMatchObject({ status: "listed", truncated: true });
    expect(listing.status === "listed" && listing.names).toHaveLength(MAX_LISTED_PROJECTS);
    expect(listing.status === "listed" && listing.names[0]).toBe("p0");
  });

  it.each([
    ["projects absent", { type: "projects.listed", truncated: false }],
    ["projects non tableau", listed("alpha")],
    ["truncated non booléen", listed(named("a"), "oui")],
  ])("réponse illisible (%s) : indisponible", async (_label, message) => {
    const result = ask();
    channel.receive(message as ChannelMessage);
    await expect(result).resolves.toEqual({ status: "unavailable" });
  });

  describe("indisponibilité", () => {
    it("canal refusé (ordinateur non relié) : indisponible, sans attendre ni rester abonné", async () => {
      channel.open = false;
      await expect(ask()).resolves.toEqual({ status: "unavailable" });
      expect(channel.listeners.size).toBe(0);
      expect(scheduler.pendingDelays).toEqual([]);
    });

    it("perte de la liaison pendant l'attente : indisponible", async () => {
      const result = ask();
      channel.unlink();
      await expect(result).resolves.toEqual({ status: "unavailable" });
      expect(channel.listeners.size).toBe(0);
    });

    it("pas de réponse au bout de 5 s : indisponible", async () => {
      expect(PROJECT_LIST_TIMEOUT_MS).toBe(5_000);
      const result = ask();
      expect(scheduler.pendingDelays).toEqual([5_000]);
      scheduler.advance(4_999);
      channel.receive({ type: "autre" });
      scheduler.advance(1);
      await expect(result).resolves.toEqual({ status: "unavailable" });
      expect(channel.listeners.size).toBe(0);
    });

    it("une réponse tardive après le délai n'a aucun effet", async () => {
      const result = ask();
      scheduler.advance(5_000);
      channel.receive(listed(named("trop-tard")));
      await expect(result).resolves.toEqual({ status: "unavailable" });
    });
  });

  it("deux demandes simultanées reçoivent chacune la réponse", async () => {
    const first = ask();
    const second = ask();
    channel.receive(listed(named("a")));
    await expect(first).resolves.toMatchObject({ names: ["a"] });
    await expect(second).resolves.toMatchObject({ names: ["a"] });
  });
});
