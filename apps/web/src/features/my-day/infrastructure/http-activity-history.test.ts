import { describe, expect, it } from "vitest";
import { HttpActivityHistory, MAX_ACTIVITY_PAGES } from "./http-activity-history";

type Entry = {
  id: string;
  at: number;
  kind: string;
  agentId: string | null;
  taskId: string | null;
};
const entry = (id: string, at: number, kind = "task.completed"): Entry => ({
  id,
  at,
  kind,
  agentId: "a1",
  taskId: "t1",
});

function fakeFetch(pages: Array<{ entries: unknown[]; nextCursor: string | null } | number>) {
  const urls: string[] = [];
  const fn = async (url: string): Promise<Response> => {
    urls.push(url);
    const page = pages[urls.length - 1];
    if (page === undefined) throw new Error("trop de pages");
    if (typeof page === "number") return new Response("{}", { status: page });
    return new Response(JSON.stringify(page), { status: 200 });
  };
  return { fn, urls };
}

describe("HttpActivityHistory", () => {
  it("lit la première page et s'arrête quand l'entrée la plus ancienne précède la borne", async () => {
    const { fn, urls } = fakeFetch([
      { entries: [entry("e3", 300), entry("e2", 200)], nextCursor: "e2" },
      { entries: [entry("e1", 50)], nextCursor: null },
    ]);
    const result = await new HttpActivityHistory(fn).since(250);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toBe("/api/activity?limit=100");
    expect(result?.records.map((r) => r.at)).toEqual([300]);
    expect(result?.truncated).toBe(false);
  });

  it("suit le curseur tant que la borne n'est pas atteinte", async () => {
    const { fn, urls } = fakeFetch([
      { entries: [entry("e3", 300)], nextCursor: "e3" },
      { entries: [entry("e2", 200), entry("e1", 100)], nextCursor: null },
    ]);
    const result = await new HttpActivityHistory(fn).since(0);
    expect(urls[1]).toBe("/api/activity?limit=100&before=e3");
    expect(result?.records).toHaveLength(3);
    expect(result?.truncated).toBe(false);
  });

  it("garde l'essentiel de chaque entrée", async () => {
    const { fn } = fakeFetch([{ entries: [entry("e1", 5, "task.started")], nextCursor: null }]);
    expect((await new HttpActivityHistory(fn).since(0))?.records).toEqual([
      { at: 5, kind: "task.started", agentId: "a1", taskId: "t1" },
    ]);
  });

  it("plafonne le nombre de pages", async () => {
    const pages = Array.from({ length: MAX_ACTIVITY_PAGES + 3 }, (_, i) => ({
      entries: [entry(`e${i}`, 1_000 - i)],
      nextCursor: `e${i}`,
    }));
    const { fn, urls } = fakeFetch(pages);
    const result = await new HttpActivityHistory(fn).since(0);
    expect(urls).toHaveLength(MAX_ACTIVITY_PAGES);
    expect(result?.truncated).toBe(true);
  });

  it("réponse illisible, refus ou panne réseau : null", async () => {
    expect(await new HttpActivityHistory(fakeFetch([500]).fn).since(0)).toBeNull();
    expect(
      await new HttpActivityHistory(
        fakeFetch([{ entries: "x" as never, nextCursor: null }]).fn,
      ).since(0),
    ).toBeNull();
    expect(
      await new HttpActivityHistory(async () => {
        throw new Error("réseau");
      }).since(0),
    ).toBeNull();
  });

  it("ignore une entrée mal formée sans perdre les autres", async () => {
    const { fn } = fakeFetch([{ entries: [{ id: "x" }, entry("e1", 5)], nextCursor: null }]);
    expect((await new HttpActivityHistory(fn).since(0))?.records).toHaveLength(1);
  });
});
