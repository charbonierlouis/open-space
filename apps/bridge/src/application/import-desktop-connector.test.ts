import { describe, expect, it } from "vitest";
import { desktopImportHarness, desktopServer, ORIGIN } from "../testing/desktop-import-harness";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import { ClaudeMcpCliError } from "./ports/claude-mcp-cli";

const SECRET = "sk-secret-123";
const ARG_SECRET = "sk-arg-456";

async function ready(
  declarations = [desktopServer("youtube", { env: { YT_TOKEN: SECRET } })],
  existing: RawMcpServer[] = [],
  programs: Record<string, string> = {},
) {
  const h = desktopImportHarness(declarations, existing, programs);
  const discovery = await h.discover.execute();
  if (discovery.state !== "ok") throw new Error("attendu : ok");
  const id = (i = 0) => discovery.entries[i]!.entryId;
  const run = (entryId = id(), requestId = "r1") =>
    h.importer.execute({ requestId, entryId, origin: ORIGIN });
  return { ...h, id, run };
}

describe("ImportDesktopConnector : import d'un serveur de Claude Desktop après accord LOCAL", () => {
  it("accord : ajoute à Claude Code la configuration complète (variables comprises)", async () => {
    const t = await ready();
    const pending = t.run();
    await vi_tick();
    expect(t.consent.asked).toHaveLength(1);
    expect(t.consent.asked[0]?.collects).toBe("none");
    t.consent.answer({ approved: true });
    expect(await pending).toEqual({
      type: "desktop_connector.imported",
      requestId: "r1",
      name: "youtube",
    });
    expect(t.cli.added).toEqual([
      {
        name: "youtube",
        configuration: {
          type: "stdio",
          command: "C:\\bin\\youtube-mcp.exe",
          args: [],
          env: { YT_TOKEN: SECRET },
        },
      },
    ]);
    expect(t.catalog.reads).toBe(2);
  });

  it("aucune valeur secrète dans l'accord, le résultat ni les journaux", async () => {
    const t = await ready([
      desktopServer("youtube", { env: { YT_TOKEN: SECRET }, args: ["--key", ARG_SECRET] }),
    ]);
    const pending = t.run();
    await vi_tick();
    const prompt = JSON.stringify(t.consent.asked);
    t.consent.answer({ approved: true });
    const result = JSON.stringify(await pending);
    const logs = t.logger.infos.concat(t.logger.errors).join("\n");
    for (const text of [prompt, result, logs]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(ARG_SECRET);
    }
    expect(prompt).toContain("YT_TOKEN");
  });

  it("refus, délai, absence d'invite : aucune écriture", async () => {
    const t = await ready();
    let pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: false });
    expect(await pending).toMatchObject({ reason: "declined" });
    pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: false, reason: "timeout" });
    expect(await pending).toMatchObject({ reason: "timeout" });
    t.consent.interactive = false;
    expect(await t.run()).toMatchObject({ reason: "no_local_approval" });
    expect(t.cli.added).toHaveLength(0);
  });

  it("identifiant inconnu : unknown_entry, aucune invite", async () => {
    const t = await ready();
    expect(await t.run("inconnu")).toMatchObject({
      type: "desktop_connector.import_failed",
      reason: "unknown_entry",
    });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("configuration modifiée depuis la découverte : changed, aucune invite", async () => {
    const t = await ready();
    t.reader.desktop = {
      state: "ok",
      value: {
        declarations: [desktopServer("youtube", { env: { YT_TOKEN: "autre" } })],
        truncated: false,
      },
    };
    expect(await t.run()).toMatchObject({ reason: "changed" });
    t.reader.desktop = { state: "ok", value: { declarations: [], truncated: false } };
    expect(await t.run()).toMatchObject({ reason: "changed" });
    t.reader.desktop = { state: "unreadable" };
    expect(await t.run()).toMatchObject({ reason: "changed" });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("serveur non importable : not_importable ; doublon : not_importable", async () => {
    const t = await ready([
      desktopServer("a", { command: "./relatif" }),
      desktopServer("my server"),
      desktopServer("my_server"),
    ]);
    expect(await t.run(t.id(0))).toMatchObject({ reason: "not_importable" });
    expect(await t.run(t.id(2))).toMatchObject({ reason: "not_importable" });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("nom apparu dans Claude Code depuis la découverte : already_exists", async () => {
    const t = await ready();
    t.catalog.servers = [
      {
        name: "youtube",
        status: "connected",
        source: "user",
        transport: "http",
        url: "https://x.example/m",
      },
    ];
    await t.list.execute({ refresh: true });
    expect(await t.run()).toMatchObject({ reason: "already_exists" });
  });

  it("nom nu : résolu dans le PATH ; introuvable : program_not_found", async () => {
    const t = await ready([desktopServer("a", { command: "uvx", args: ["srv"] })], undefined, {
      uvx: "/usr/bin/uvx",
    });
    const pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: true });
    await pending;
    expect(t.cli.added[0]?.configuration).toMatchObject({ command: "/usr/bin/uvx", args: ["srv"] });
    const missing = await ready([desktopServer("b", { command: "inconnu" })]);
    expect(await missing.run()).toMatchObject({ reason: "program_not_found" });
    expect(missing.consent.asked).toHaveLength(0);
  });

  it("npx résolu en .cmd (Windows) : lancé par cmd /c, avec cmd résolu", async () => {
    const t = await ready(
      [desktopServer("a", { command: "npx", args: ["-y", "pkg@1.0.0"] })],
      undefined,
      {
        npx: "C:\\npm\\npx.cmd",
        cmd: "C:\\Windows\\System32\\cmd.exe",
      },
    );
    const pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: true });
    await pending;
    expect(t.cli.added[0]?.configuration).toMatchObject({
      command: "C:\\Windows\\System32\\cmd.exe",
      args: ["/c", "C:\\npm\\npx.cmd", "-y", "pkg@1.0.0"],
    });
    expect(JSON.stringify(t.consent.asked)).toContain("C:\\\\npm\\\\npx.cmd");
  });

  it("cmd introuvable dans le PATH : repli sur ComSpec", async () => {
    const t = await ready([desktopServer("a", { command: "npm", args: ["x"] })], undefined, {
      npm: "C:\\npm\\npm.cmd",
    });
    const pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: true });
    await pending;
    expect(t.cli.added[0]?.configuration).toMatchObject({
      command: "C:\\Windows\\System32\\cmd.exe",
    });
  });

  it("résolu en .cmd avec un argument à métacaractère : not_importable", async () => {
    const t = await ready([desktopServer("a", { command: "npx", args: ["a&b"] })], undefined, {
      npx: "C:\\npm\\npx.cmd",
    });
    expect(await t.run()).toMatchObject({ reason: "not_importable" });
    expect(t.consent.asked).toHaveLength(0);
  });

  it("chemin absolu vers un .cmd : cmd /c, script gardé", async () => {
    const t = await ready(
      [desktopServer("a", { command: "C:\\tools\\run.cmd", args: ["x"] })],
      undefined,
      {
        cmd: "C:\\Windows\\System32\\cmd.exe",
      },
    );
    const pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: true });
    await pending;
    expect(t.cli.added[0]?.configuration).toMatchObject({
      command: "C:\\Windows\\System32\\cmd.exe",
      args: ["/c", "C:\\tools\\run.cmd", "x"],
    });
  });

  it("serveur distant : adresse et en-têtes repris", async () => {
    const t = await ready([
      desktopServer("remote", {
        transport: "http",
        command: undefined,
        url: "https://mcp.example.com/mcp",
        headers: { Authorization: `Bearer ${SECRET}` },
      }),
    ]);
    const pending = t.run();
    await vi_tick();
    expect(JSON.stringify(t.consent.asked)).not.toContain(SECRET);
    t.consent.answer({ approved: true });
    await pending;
    expect(t.cli.added[0]?.configuration).toEqual({
      type: "http",
      url: "https://mcp.example.com/mcp",
      headers: { Authorization: `Bearer ${SECRET}` },
    });
  });

  it("erreurs de la CLI : raison énumérée, jamais le message", async () => {
    const t = await ready();
    t.cli.addError = new ClaudeMcpCliError("binary_not_found");
    let pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ reason: "binary_not_found" });
    t.cli.addError = new Error(`échec ${SECRET}`);
    pending = t.run();
    await vi_tick();
    t.consent.answer({ approved: true });
    expect(await pending).toMatchObject({ reason: "failed" });
    expect(t.logger.infos.concat(t.logger.errors).join("\n")).not.toContain(SECRET);
  });

  it("saisie locale qui échoue : failed ; arrêt du bridge : refus", async () => {
    const t = await ready();
    let pending = t.run();
    await vi_tick();
    t.consent.fail(new Error("terminal fermé"));
    expect(await pending).toMatchObject({ reason: "failed" });
    pending = t.run();
    await vi_tick();
    t.importer.abort();
    expect(await pending).toMatchObject({ reason: "declined" });
  });

  it("deux demandes simultanées pour la même entrée partagent un seul accord", async () => {
    const t = await ready();
    const a = t.run(undefined, "r1");
    const b = t.run(undefined, "r2");
    await vi_tick();
    expect(t.consent.asked).toHaveLength(1);
    t.consent.answer({ approved: true });
    expect(await a).toMatchObject({ requestId: "r1", name: "youtube" });
    expect(await b).toMatchObject({ requestId: "r2", name: "youtube" });
    expect(t.cli.added).toHaveLength(1);
  });
});

/** Laisse les promesses en attente avancer (lectures asynchrones avant l'invite). */
const vi_tick = async (): Promise<void> => {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
};
