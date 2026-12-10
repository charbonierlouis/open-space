import { describe, expect, it } from "vitest";
import { candidateOf, type ImportCandidate } from "./candidate";
import { mergeCandidates } from "./merge";

const candidate = (over: Parameters<typeof candidateOf>[0]): ImportCandidate => {
  const result = candidateOf(over);
  if (!result) throw new Error("ignoré");
  return result;
};
const stripe = (name = "stripe") =>
  candidate({ name, type: "http", url: "https://mcp.stripe.example.invalid/mcp" });

describe("mergeCandidates — clé de doublon et fusion des origines", () => {
  it("même URL nettoyée dans deux sources : une entrée, deux origines (ordre de découverte)", () => {
    const merged = mergeCandidates([
      { candidate: stripe(), origin: { source: "claude_code_user" }, locator: "L1" },
      { candidate: stripe("Stripe"), origin: { source: "claude_desktop" }, locator: "L2" },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.origins).toEqual([
      { source: "claude_code_user" },
      { source: "claude_desktop" },
    ]);
    expect(merged[0]!.locators).toEqual(["L1", "L2"]);
    expect(merged[0]!.candidate.importable && merged[0]!.candidate.ref.name).toBe("stripe");
  });

  it("l'URL est comparée APRÈS nettoyage : un jeton de requête n'empêche pas la fusion", () => {
    const merged = mergeCandidates([
      {
        candidate: candidate({ name: "a", type: "http", url: "https://h.example/mcp?token=A" }),
        origin: { source: "claude_code_user" },
        locator: 1,
      },
      {
        candidate: candidate({ name: "b", type: "http", url: "https://h.example/mcp" }),
        origin: { source: "claude_desktop" },
        locator: 2,
      },
    ]);
    expect(merged).toHaveLength(1);
  });

  it("même commande : fusion ; même commande en projets différents : origines distinctes", () => {
    const run = (project: string) => ({
      candidate: candidate({ name: "s", command: "npx", args: ["-y", "serveur"] }),
      origin: { source: "claude_code_project" as const, project },
      locator: project,
    });
    const merged = mergeCandidates([run("shop"), run("blog"), run("shop")]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.origins).toEqual([
      { source: "claude_code_project", project: "shop" },
      { source: "claude_code_project", project: "blog" },
    ]);
  });

  it("transports différents pour la même URL : deux entrées (empreintes différentes)", () => {
    const merged = mergeCandidates([
      {
        candidate: candidate({ name: "a", type: "http", url: "https://h.example/mcp" }),
        origin: { source: "claude_code_user" },
        locator: 1,
      },
      {
        candidate: candidate({ name: "a", type: "sse", url: "https://h.example/mcp" }),
        origin: { source: "claude_code_user" },
        locator: 2,
      },
    ]);
    expect(merged).toHaveLength(2);
  });

  it("garde l'ordre de première apparition et les secrets du premier candidat", () => {
    const withSecret = candidate({
      name: "a",
      command: "node",
      env: { T: "premier" },
    });
    const other = candidate({ name: "a", command: "node", env: { T: "second" } });
    const merged = mergeCandidates([
      { candidate: withSecret, origin: { source: "claude_code_user" }, locator: 1 },
      { candidate: stripe(), origin: { source: "claude_code_user" }, locator: 2 },
      { candidate: other, origin: { source: "claude_desktop" }, locator: 3 },
    ]);
    expect(merged.map((entry) => entry.locators)).toEqual([[1, 3], [2]]);
    expect(merged[0]!.candidate.secrets.env).toEqual({ T: "premier" });
  });

  it("entrées refusées : fusionnées si même sorte, nom et motif ; sinon distinctes", () => {
    const bad = (name: string, type: string) => candidate({ name, type, url: "wss://x.example" });
    const merged = mergeCandidates([
      { candidate: bad("ws1", "ws"), origin: { source: "claude_code_user" }, locator: 1 },
      { candidate: bad("ws1", "ws"), origin: { source: "claude_desktop" }, locator: 2 },
      { candidate: bad("ws2", "ws"), origin: { source: "claude_desktop" }, locator: 3 },
      {
        candidate: candidate({ name: "ws1", command: "sh", args: ["-c", "a|b"] }),
        origin: { source: "claude_desktop" },
        locator: 4,
      },
    ]);
    expect(merged).toHaveLength(3);
    expect(merged[0]!.origins).toHaveLength(2);
  });

  it("liste vide : rien", () => {
    expect(mergeCandidates([])).toEqual([]);
  });
});
