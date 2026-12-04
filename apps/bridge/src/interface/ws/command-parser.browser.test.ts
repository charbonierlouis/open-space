import { MAX_BROWSER_ALLOWED_DOMAINS, MAX_BROWSER_DOMAIN_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const ASSIGN = {
  type: "task.assign",
  taskId: "t",
  attemptId: "at-1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "p",
};

const parse = (value: unknown) => parseAppCommand(JSON.stringify(value));

describe("parseAppCommand : agentId des commandes browser.* (S9)", () => {
  it.each(["a b", "a/../b", "x".repeat(65), "é", "a\nb"])("refuse l'identifiant %j", (agentId) => {
    expect(parse({ type: "browser.stop", agentId })).toMatchObject({ ok: false });
    expect(parse({ type: "browser.watch", agentId })).toMatchObject({ ok: false });
  });

  it("accepte un identifiant courant", () => {
    expect(parse({ type: "browser.stop", agentId: "agent_1-A" })).toMatchObject({ ok: true });
  });
});

describe("parseAppCommand : commandes browser.*", () => {
  it.each(["watch", "unwatch", "stop", "takeover", "resume"] as const)(
    "traduit browser.%s",
    (action) => {
      expect(parse({ type: `browser.${action}`, agentId: "a1" })).toEqual({
        ok: true,
        command: { kind: "browser", action, agentId: "a1" },
      });
    },
  );

  it.each(["watch", "unwatch", "stop", "takeover", "resume"])(
    "refuse browser.%s sans agentId valide",
    (action) => {
      for (const agentId of [undefined, "", 3, null, {}]) {
        const result = parse({ type: `browser.${action}`, agentId });
        expect(result).toEqual({ ok: false, error: `browser.${action} : agentId requis` });
      }
    },
  );

  it("ignore les champs superflus (aucune entrée clavier ou souris n'est lue)", () => {
    expect(parse({ type: "browser.stop", agentId: "a1", x: 3, text: "secret" })).toEqual({
      ok: true,
      command: { kind: "browser", action: "stop", agentId: "a1" },
    });
  });
});

describe("parseAppCommand : task.assign.browser", () => {
  const assign = (browser: unknown) => parse({ ...ASSIGN, browser });

  const policyOf = (result: ReturnType<typeof parseAppCommand>) => {
    if (!result.ok || result.command.kind !== "assign") throw new Error("assign attendu");
    return result.command.command.browser;
  };

  it("sans politique : aucune restriction (browser absent)", () => {
    expect(policyOf(parse(ASSIGN))).toBeUndefined();
  });

  it("accepte une politique sans liste (aucune restriction de domaine)", () => {
    expect(policyOf(assign({}))).toEqual({});
  });

  it("accepte une liste, vide comprise (vide : toute navigation demande)", () => {
    expect(policyOf(assign({ allowedDomains: ["example.com", "a-b.fr"] }))).toEqual({
      allowedDomains: ["example.com", "a-b.fr"],
    });
    expect(policyOf(assign({ allowedDomains: [] }))).toEqual({ allowedDomains: [] });
  });

  it("retire les champs superflus de la politique", () => {
    expect(policyOf(assign({ allowedDomains: ["example.com"], extra: 1 }))).toEqual({
      allowedDomains: ["example.com"],
    });
  });

  it.each([
    ["une politique non objet", "oui"],
    ["un tableau comme politique", []],
    ["null", null],
    ["une liste non tableau", { allowedDomains: "example.com" }],
    ["une entrée non chaîne", { allowedDomains: [3] }],
    ["un schéma dans l'entrée", { allowedDomains: ["https://example.com"] }],
    ["un port dans l'entrée", { allowedDomains: ["example.com:8080"] }],
    ["un chemin dans l'entrée", { allowedDomains: ["example.com/a"] }],
    ["un joker", { allowedDomains: ["*.example.com"] }],
    ["des majuscules", { allowedDomains: ["Example.com"] }],
    ["une entrée vide", { allowedDomains: [""] }],
    ["un doublon", { allowedDomains: ["example.com", "example.com"] }],
    [
      "une entrée trop longue",
      { allowedDomains: [`${"a".repeat(MAX_BROWSER_DOMAIN_LENGTH)}.com`] },
    ],
    [
      "trop d'entrées",
      {
        allowedDomains: Array.from(
          { length: MAX_BROWSER_ALLOWED_DOMAINS + 1 },
          (_, i) => `d${i}.com`,
        ),
      },
    ],
  ])("refuse %s, avec le taskId", (_label, browser) => {
    const result = assign(browser);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/^task\.assign : browser/);
    expect(result.taskId).toBe("t");
  });

  it("n'aboutit à aucune session : la commande entière est refusée", () => {
    expect(assign({ allowedDomains: [1] }).ok).toBe(false);
  });
});
