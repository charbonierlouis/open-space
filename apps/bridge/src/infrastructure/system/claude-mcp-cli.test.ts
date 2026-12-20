import { describe, expect, it } from "vitest";
import { FakeLogger } from "../../testing/fake-logger";
import { ClaudeMcpCliError } from "../../application/ports/claude-mcp-cli";
import {
  CLAUDE_MCP_CLI_TIMEOUT_MS,
  ClaudeCodeMcpCli,
  spawnClaude,
  type ClaudeRun,
  type ClaudeRunResult,
} from "./claude-mcp-cli";

function setup(result: ClaudeRunResult | Error, binary: string | null = "/sdk/claude") {
  const runs: Array<{
    file: string;
    args: string[];
    input?: string | undefined;
    timeoutMs: number;
  }> = [];
  const run: ClaudeRun = (file, args, options) => {
    runs.push({ file, args, input: options.input, timeoutMs: options.timeoutMs });
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  };
  return { cli: new ClaudeCodeMcpCli({ resolveBinary: () => binary, run }), runs };
}

const ok: ClaudeRunResult = { code: 0, stdout: "", stderr: "" };

describe("ClaudeCodeMcpCli.add (#290, D4)", () => {
  it("add-json en portée utilisateur : le JSON passe par l'entrée standard, jamais par les arguments", async () => {
    const { cli, runs } = setup(ok);
    await cli.add("github", {
      type: "stdio",
      command: "npx",
      args: ["-y", "@acme/github"],
      env: { TOKEN: "SECRET-123" },
    });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.file).toBe("/sdk/claude");
    expect(runs[0]!.args).toEqual(["mcp", "add-json", "github", "-", "--scope", "user"]);
    expect(runs[0]!.args.join(" ")).not.toContain("SECRET-123");
    expect(JSON.parse(runs[0]!.input!)).toEqual({
      type: "stdio",
      command: "npx",
      args: ["-y", "@acme/github"],
      env: { TOKEN: "SECRET-123" },
    });
    expect(runs[0]!.timeoutMs).toBe(CLAUDE_MCP_CLI_TIMEOUT_MS);
  });

  it("binaire introuvable : binary_not_found, rien n'est lancé", async () => {
    const { cli, runs } = setup(ok, null);
    await expect(cli.add("x", { type: "http", url: "https://a.b/" })).rejects.toMatchObject({
      reason: "binary_not_found",
    });
    expect(runs).toEqual([]);
  });

  it("un nom qui ressemble à une option n'atteint jamais la ligne de commande", async () => {
    const { cli, runs } = setup(ok);
    await expect(cli.add("--scope", { type: "http", url: "https://a.b/" })).rejects.toBeInstanceOf(
      ClaudeMcpCliError,
    );
    expect(runs).toEqual([]);
  });

  it("« already exists » sur la sortie d'erreur : already_exists", async () => {
    const { cli } = setup({ code: 1, stdout: "", stderr: "MCP server github already exists" });
    await expect(cli.add("github", { type: "http", url: "https://a.b/" })).rejects.toMatchObject({
      reason: "already_exists",
    });
  });

  it("autre échec : failed, sans jamais citer la sortie (elle peut contenir un secret)", async () => {
    const { cli } = setup({ code: 1, stdout: "", stderr: "boom SECRET-123" });
    const error = await cli.add("github", { type: "http", url: "https://a.b/" }).then(
      () => new Error("aucune erreur"),
      (e: unknown) => e as Error,
    );
    expect(error).toMatchObject({ reason: "failed" });
    expect(error.message).not.toContain("SECRET");
  });

  it("délai dépassé : timeout ; programme absent : binary_not_found", async () => {
    await expect(
      setup(new ClaudeMcpCliError("timeout")).cli.add("a", { type: "http", url: "https://a.b/" }),
    ).rejects.toMatchObject({ reason: "timeout" });
    await expect(
      setup(Object.assign(new Error("spawn"), { code: "ENOENT" })).cli.add("a", {
        type: "http",
        url: "https://a.b/",
      }),
    ).rejects.toMatchObject({ reason: "binary_not_found" });
  });
});

describe("ClaudeCodeMcpCli.remove (#290, D5)", () => {
  it("remove en portée utilisateur, sans entrée standard", async () => {
    const { cli, runs } = setup(ok);
    expect(await cli.remove("github")).toBe("removed");
    expect(runs[0]!.args).toEqual(["mcp", "remove", "github", "--scope", "user"]);
    expect(runs[0]!.input).toBeUndefined();
  });

  it("serveur introuvable pour la CLI : not_found", async () => {
    const { cli } = setup({ code: 1, stdout: "", stderr: "No MCP server found with name: github" });
    expect(await cli.remove("github")).toBe("not_found");
  });

  it("« not found » d'une autre cause (fichier, binaire) n'est PAS un serveur absent : failed", async () => {
    for (const stderr of [
      "Error: config file not found",
      "claude: command not found",
      "Server not found in project settings",
    ]) {
      const { cli } = setup({ code: 1, stdout: "", stderr });
      await expect(cli.remove("github")).rejects.toMatchObject({ reason: "failed" });
    }
  });

  it("serveur absent de la portée utilisateur : not_found", async () => {
    const { cli } = setup({
      code: 1,
      stdout: "",
      stderr: "No user-scoped MCP server found with name: github",
    });
    expect(await cli.remove("github")).toBe("not_found");
  });

  it("un script .cmd (EINVAL sous Windows) : failed, la cause est journalisée sans le message", async () => {
    const logger = new FakeLogger();
    const run: ClaudeRun = () =>
      Promise.reject(
        Object.assign(new Error("spawn EINVAL SUPER-SECRET-VALUE-123"), { code: "EINVAL" }),
      );
    const cli = new ClaudeCodeMcpCli({
      resolveBinary: () => "C:\\outils\\claude.cmd",
      run,
      logger,
    });
    await expect(cli.remove("github")).rejects.toMatchObject({ reason: "failed" });
    const journal = logger.errors.join("\n");
    expect(journal).toContain("EINVAL");
    expect(journal).toContain(".cmd");
    expect(journal).not.toContain("SUPER-SECRET-VALUE-123");
  });

  it("un nom commençant par un tiret est refusé sans lancer la CLI", async () => {
    const { cli, runs } = setup(ok);
    await expect(cli.remove("-x")).rejects.toBeInstanceOf(ClaudeMcpCliError);
    expect(runs).toEqual([]);
  });

  it("échec : failed", async () => {
    const { cli } = setup({ code: 2, stdout: "", stderr: "?" });
    await expect(cli.remove("github")).rejects.toMatchObject({ reason: "failed" });
  });
});

describe("spawnClaude (processus réel, sans shell)", () => {
  const node = process.execPath;

  it("transmet l'entrée standard et rend le code de sortie", async () => {
    const result = await spawnClaude(node, ["-e", "process.stdin.pipe(process.stdout)"], {
      input: "bonjour",
      timeoutMs: 10_000,
    });
    expect(result).toMatchObject({ code: 0, stdout: "bonjour" });
  });

  it("n'interprète pas les métacaractères de shell dans les arguments", async () => {
    const result = await spawnClaude(
      node,
      ["-e", "process.stdout.write(process.argv[1])", "a b; echo piege && $(x)"],
      { timeoutMs: 10_000 },
    );
    expect(result.stdout).toBe("a b; echo piege && $(x)");
  });

  it("délai dépassé : le processus est tué et la promesse rejette en timeout", async () => {
    await expect(
      spawnClaude(node, ["-e", "setTimeout(() => {}, 60000)"], { timeoutMs: 200 }),
    ).rejects.toMatchObject({ reason: "timeout" });
  });

  it("programme introuvable : ENOENT", async () => {
    await expect(
      spawnClaude("programme-qui-n-existe-pas-xyz", [], { timeoutMs: 5_000 }),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });
});
