import { describe, expect, it } from "vitest";
import { desktopImportHarness, desktopServer } from "../testing/desktop-import-harness";

describe("DiscoverDesktopConnectors : serveurs de Claude Desktop importables", () => {
  it("liste chaque serveur avec un identifiant opaque et un résumé sans secret", async () => {
    const h = desktopImportHarness([
      desktopServer("youtube", {
        env: { YT_TOKEN: "sk-secret-123" },
        args: ["--key", "sk-arg-456"],
      }),
    ]);
    const result = await h.discover.execute();
    expect(result).toMatchObject({
      state: "ok",
      truncated: false,
      entries: [
        {
          entryId: "entry-1",
          originalName: "youtube",
          proposedName: "youtube",
          program: "youtube-mcp.exe",
          secretCount: 1,
          importable: true,
          reason: null,
        },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/sk-secret-123|sk-arg-456|C:\\\\bin/);
  });

  it("un nom déjà dans Claude Code est refusé (liste de Claude Code croisée)", async () => {
    const h = desktopImportHarness(
      [desktopServer("github")],
      [
        {
          name: "github",
          status: "connected",
          source: "user",
          transport: "http",
          url: "https://x.example/mcp",
        },
      ],
    );
    const result = await h.discover.execute();
    expect(result).toMatchObject({
      entries: [{ importable: false, reason: "already_in_claude_code" }],
    });
  });

  it("deux entrées au même nom proposé : la seconde est signalée comme doublon", async () => {
    const h = desktopImportHarness([desktopServer("my server"), desktopServer("my_server")]);
    const result = await h.discover.execute();
    if (result.state !== "ok") throw new Error("attendu : ok");
    expect(result.entries.map((e) => [e.importable, e.reason])).toEqual([
      [true, null],
      [false, "duplicate_name"],
    ]);
  });

  it.each(["absent", "unreadable", "invalid", "too_large", "unsupported"] as const)(
    "source %s : l'état seul est rendu",
    async (state) => {
      const h = desktopImportHarness([]);
      h.reader.desktop = { state };
      expect(await h.discover.execute()).toEqual({ state });
    },
  );

  it("un lecteur qui lève donne unreadable, sans le message dans le journal", async () => {
    const h = desktopImportHarness([]);
    h.reader.failWith = new Error("contenu secret sk-zzz");
    expect(await h.discover.execute()).toEqual({ state: "unreadable" });
    expect(h.logger.infos.concat(h.logger.errors).join("\n")).not.toContain("sk-zzz");
  });

  it("liste de Claude Code indisponible : la découverte reste possible", async () => {
    const h = desktopImportHarness([desktopServer("a")]);
    h.catalog.failure = new Error("boom");
    expect(await h.discover.execute()).toMatchObject({ state: "ok" });
  });

  it("signale le fichier tronqué et passe les bornes de lecture", async () => {
    const h = desktopImportHarness([desktopServer("a")]);
    h.reader.desktop = {
      state: "ok",
      value: { declarations: [desktopServer("a")], truncated: true },
    };
    expect(await h.discover.execute()).toMatchObject({ truncated: true });
    expect(h.reader.limits[0]?.maxBytes).toBeGreaterThan(0);
  });

  it("une nouvelle découverte renouvelle les identifiants : les anciens sont inconnus", async () => {
    const h = desktopImportHarness([desktopServer("a")]);
    await h.discover.execute();
    expect(h.discover.entryOf("entry-1")).toBeDefined();
    await h.discover.execute();
    expect(h.discover.entryOf("entry-1")).toBeUndefined();
    expect(h.discover.entryOf("entry-2")).toBeDefined();
  });
});
