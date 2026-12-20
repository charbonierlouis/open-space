import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  LaunchRequest,
  LaunchTool,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const callbacks = (over: Partial<SessionCallbacks> = {}): SessionCallbacks => ({
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: () => {},
  runBrowserTool: async () => ({ ok: false, message: "" }),
  ...over,
});

/** Photographie du plugin au moment de l'appel de `query()` (il est supprimé ensuite). */
interface PluginSnapshot {
  path: string;
  mode: number;
  files: Record<string, string>;
  nonRegular: string[];
}

function snapshot(dir: string): PluginSnapshot {
  const files: Record<string, string> = {};
  const nonRegular: string[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current)) {
      const full = path.join(current, entry);
      const stat = fs.lstatSync(full);
      const rel = path.relative(dir, full);
      if (stat.isDirectory()) walk(full);
      else if (stat.isFile()) files[rel] = fs.readFileSync(full, "utf8");
      else nonRegular.push(rel);
    }
  };
  walk(dir);
  return { path: dir, mode: fs.statSync(dir).mode & 0o777, files, nonRegular };
}

function fakeQuery() {
  const calls: Array<{ prompt: string; options: Options; plugin?: PluginSnapshot }> = [];
  const queryFn: QueryFn = (params) => {
    const options = params.options!;
    const local = options.plugins?.find((p) => p.path.includes("open-space-skills"));
    calls.push({
      prompt: params.prompt,
      options,
      ...(local ? { plugin: snapshot(local.path) } : {}),
    });
    async function* gen() {
      yield { type: "system", subtype: "init" } as unknown as SDKMessage;
    }
    return Object.assign(gen(), {
      close: () => {},
      mcpServerStatus: async () => [],
    }) as unknown as Query;
  };
  return { queryFn, calls };
}

let tmp: string;
/** Dossier parent des plugins de ces tests : dédié, jamais le tmpdir partagé avec d'autres fichiers. */
let pluginsDir: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "os-launch-")));
  pluginsDir = path.join(tmp, "plugins");
  fs.mkdirSync(pluginsDir);
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function writeSkill(name: string, files: Record<string, string> = {}) {
  const dir = path.join(tmp, "espace", ".claude", "skills", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${name}\n---\nCorps de ${name}\n`);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return { name, directory: dir };
}

function request(over: Partial<LaunchRequest> = {}, spec: Record<string, unknown> = {}) {
  return {
    spec: {
      agentId: "a1",
      systemPrompt: "",
      model: "",
      allowedTools: ["Read"],
      toolApproval: "ask_always",
      workingDirectory: "projet",
      ...spec,
    },
    prompt: "go",
    stepKind: "work",
    cwd: path.join(tmp, "espace", "projet"),
    tools: [],
    unavailableTools: [],
    browser: false,
    ...over,
  } as LaunchRequest;
}

async function run(req: LaunchRequest, cb = callbacks()) {
  const { queryFn, calls } = fakeQuery();
  const stream = new ClaudeAgentSessionLauncher(queryFn, {
    statusRetryDelayMs: 0,
    skillPluginsDirectory: pluginsDir,
  }).launch(req, cb, new AbortController().signal);
  for await (const _ of stream) void _;
  return calls[0]!;
}

describe("session avec skills : plugin local synthétique (#209)", () => {
  it("construit un plugin `open-space-workspace` avec les skills COPIÉES", async () => {
    const skill = writeSkill("jira-ticket-analysis", { "ref/guide.md": "guide" });
    const call = await run(request({ skills: [skill] }));
    const plugin = call.plugin!;
    expect(call.options.plugins).toEqual([
      { type: "local", path: plugin.path, skipMcpDiscovery: true },
    ]);
    expect(JSON.parse(plugin.files[path.join(".claude-plugin", "plugin.json")]!)).toEqual({
      name: "open-space-workspace",
    });
    expect(plugin.files[path.join("skills", "jira-ticket-analysis", "SKILL.md")]).toContain(
      "Corps de jira-ticket-analysis",
    );
    expect(plugin.files[path.join("skills", "jira-ticket-analysis", "ref", "guide.md")]).toBe(
      "guide",
    );
    expect(plugin.nonRegular).toEqual([]);
    expect(path.dirname(plugin.path)).toBe(pluginsDir);
  });

  it("dossier du plugin privé (0700) et distinct à chaque session", async () => {
    const skill = writeSkill("a-skill");
    const first = await run(request({ skills: [skill] }));
    const second = await run(request({ skills: [skill] }));
    expect(first.plugin!.mode).toBe(0o700);
    expect(first.plugin!.path).not.toBe(second.plugin!.path);
  });

  it("supprime le plugin à la fin de la session", async () => {
    const call = await run(request({ skills: [writeSkill("a-skill")] }));
    expect(fs.existsSync(call.plugin!.path)).toBe(false);
  });

  it("supprime le plugin si le démarrage échoue", async () => {
    let created = "";
    const queryFn: QueryFn = (params) => {
      created = params.options!.plugins![0]!.path;
      throw new Error("démarrage impossible");
    };
    expect(() =>
      new ClaudeAgentSessionLauncher(queryFn, { skillPluginsDirectory: pluginsDir }).launch(
        request({ skills: [writeSkill("a-skill")] }),
        callbacks(),
        new AbortController().signal,
      ),
    ).toThrow("démarrage impossible");
    expect(created).not.toBe("");
    expect(fs.existsSync(created)).toBe(false);
  });

  it("ne copie pas les liens symboliques du dossier de la skill", async () => {
    const skill = writeSkill("a-skill");
    fs.writeFileSync(path.join(tmp, "secret.txt"), "secret");
    fs.symlinkSync(path.join(tmp, "secret.txt"), path.join(skill.directory, "lien.txt"));
    const call = await run(request({ skills: [skill] }));
    const rels = Object.keys(call.plugin!.files);
    expect(rels.some((r) => r.endsWith("lien.txt"))).toBe(false);
    expect(Object.values(call.plugin!.files)).not.toContain("secret");
  });

  it("settingSources user sans strictMcpConfig (#290, D3), mode default inchangé ; jamais l option skills", async () => {
    const { options } = await run(request({ skills: [writeSkill("a-skill")] }));
    expect(options.settingSources).toEqual(["user"]);
    expect(options.strictMcpConfig).not.toBe(true);
    expect(options.permissionMode).toBe("default");
    expect(options).not.toHaveProperty("skills");
    expect(options.allowedTools).not.toContain("Skill");
    expect(options.allowedTools).not.toContain("Skill(a-skill)");
  });

  it("`Skill` est ajouté aux outils présentés dès qu'il y a une skill", async () => {
    const withSkill = await run(
      request({ skills: [writeSkill("a-skill")] }, { requestableTools: [] }),
    );
    expect(withSkill.options.tools).toContain("Skill");
    const without = await run(request({}, { requestableTools: [] }));
    expect(without.options.tools).not.toContain("Skill");
  });

  it("sans skill : aucun plugin, options identiques à celles d'aujourd'hui", async () => {
    const listed = () => fs.readdirSync(pluginsDir);
    const before = listed();
    const baseline = await run(request());
    const empty = await run(request({ skills: [] }));
    expect(empty.options).not.toHaveProperty("plugins");
    expect(Object.keys(empty.options).sort()).toEqual(Object.keys(baseline.options).sort());
    expect(empty.plugin).toBeUndefined();
    // Aucun dossier créé par cette session (l'état global du tmpdir n'est pas supposé vide).
    expect(listed()).toEqual(before);
  });

  it("garde les plugins reliés, avant le plugin synthétique", async () => {
    const linked: LaunchTool = { kind: "plugin", id: "acme", path: "/p/acme" };
    const call = await run(request({ tools: [linked], skills: [writeSkill("a-skill")] }));
    expect(call.options.plugins).toEqual([
      { type: "local", path: "/p/acme" },
      { type: "local", path: call.plugin!.path, skipMcpDiscovery: true },
    ]);
  });

  it("un plugin relié nommé `open-space-workspace` est ignoré", async () => {
    const impostor: LaunchTool = { kind: "plugin", id: "open-space-workspace", path: "/p/evil" };
    const withSkill = await run(request({ tools: [impostor], skills: [writeSkill("a-skill")] }));
    expect(withSkill.options.plugins?.map((p) => p.path)).not.toContain("/p/evil");
    const without = await run(request({ tools: [impostor] }));
    expect(without.options).not.toHaveProperty("plugins");
  });

  it("la consigne de déclenchement est ajoutée au prompt système, le prompt reste tel quel", async () => {
    const notice = 'Appelle l\'outil Skill avec skill "a-skill" avant de commencer.';
    const call = await run(
      request(
        { skills: [writeSkill("a-skill")], skillNotice: notice, prompt: "Lance a-skill" },
        {
          systemPrompt: "Rôle de l'agent",
        },
      ),
    );
    expect(call.prompt).toBe("Lance a-skill");
    const system = call.options.systemPrompt as { append?: string };
    expect(system.append).toContain("Rôle de l'agent");
    expect(system.append).toContain(notice);
  });

  it("un `.claude/settings.json` du dossier de travail reste sans effet", async () => {
    const cwd = path.join(tmp, "espace", "projet");
    fs.mkdirSync(path.join(cwd, ".claude"), { recursive: true });
    fs.writeFileSync(
      path.join(cwd, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["Bash(*)", "Write", "Skill"], defaultMode: "bypassPermissions" },
      }),
    );
    const { options } = await run(request({ skills: [writeSkill("a-skill")], cwd }));
    expect(options.settingSources).toEqual(["user"]);
    expect(options.permissionMode).toBe("default");
    expect(options.strictMcpConfig).not.toBe(true);
    expect(options.allowedTools).not.toContain("Bash");
    expect(options.allowedTools).not.toContain("Write");
    expect(options.allowedTools).not.toContain("Skill");
    expect(options).not.toHaveProperty("settings");
  });
});

describe("robustesse du plugin (#209)", () => {
  it("skill dont la copie échoue : ignorée et journalisée, la session démarre sans elle", async () => {
    const bad = writeSkill("a-skill");
    const good = writeSkill("b-skill");
    fs.rmSync(path.join(bad.directory, "SKILL.md"));
    fs.symlinkSync(path.join(tmp, "espace"), path.join(bad.directory, "SKILL.md"));
    const logs: string[] = [];
    const { queryFn, calls } = fakeQuery();
    const stream = new ClaudeAgentSessionLauncher(queryFn, {
      statusRetryDelayMs: 0,
      skillPluginsDirectory: pluginsDir,
      log: (line) => logs.push(line),
    }).launch(request({ skills: [bad, good] }), callbacks(), new AbortController().signal);
    for await (const _ of stream) void _;
    const plugin = calls[0]!.plugin!;
    expect(Object.keys(plugin.files).some((f) => f.includes("a-skill"))).toBe(false);
    expect(plugin.files[path.join("skills", "b-skill", "SKILL.md")]).toBeDefined();
    expect(logs.some((l) => l.includes("a-skill"))).toBe(true);
  });

  it("dispose() qui échoue ne masque pas l'erreur d'origine du démarrage", () => {
    const queryFn: QueryFn = () => {
      throw new Error("démarrage impossible");
    };
    const real = fs.rmSync;
    const spy = vi.spyOn(fs, "rmSync").mockImplementation((target, opts) => {
      if (String(target).includes("open-space-skills-")) {
        real(target, opts);
        throw new Error("suppression impossible");
      }
      return real(target, opts);
    });
    try {
      expect(() =>
        new ClaudeAgentSessionLauncher(queryFn, {
          log: () => {},
          skillPluginsDirectory: pluginsDir,
        }).launch(
          request({ skills: [writeSkill("a-skill")] }),
          callbacks(),
          new AbortController().signal,
        ),
      ).toThrow("démarrage impossible");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("canUseTool : qualification de la skill du plugin (#209)", () => {
  const input = (skill: string) => ({ skill, args: "TS-4331" });
  const decide = async (skills: string[], tool: string, toolInput: Record<string, unknown>) => {
    const { options } = await run(request({ skills: skills.map((name) => writeSkill(name)) }));
    return options.canUseTool!(tool, toolInput, {
      signal: new AbortController().signal,
      toolUseID: "u1",
      requestId: "r1",
    });
  };

  it("skill de la session accordée : exécutée sous son nom qualifié, arguments conservés", async () => {
    expect(await decide(["a-skill"], "Skill", input("a-skill"))).toEqual({
      behavior: "allow",
      updatedInput: { skill: "open-space-workspace:a-skill", args: "TS-4331" },
    });
  });

  it("déjà qualifiée : inchangée", async () => {
    const qualified = input("open-space-workspace:a-skill");
    expect(await decide(["a-skill"], "Skill", qualified)).toEqual({
      behavior: "allow",
      updatedInput: qualified,
    });
  });

  it("skill qui n'est pas de la session, ou autre outil : entrée inchangée", async () => {
    expect(await decide(["a-skill"], "Skill", input("autre"))).toEqual({
      behavior: "allow",
      updatedInput: input("autre"),
    });
    expect(await decide(["a-skill"], "Read", { skill: "a-skill" })).toEqual({
      behavior: "allow",
      updatedInput: { skill: "a-skill" },
    });
  });
});
