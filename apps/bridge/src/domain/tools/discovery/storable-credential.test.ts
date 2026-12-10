import { describe, expect, it } from "vitest";
import { MAX_ENVIRONMENT_VARIABLES } from "../credential";
import { candidateOf, pluginCandidateOf, type ImportCandidate } from "./candidate";
import { storableCredential } from "./storable-credential";

function importable(candidate: ImportCandidate | undefined) {
  if (!candidate?.importable) throw new Error("candidat refusé");
  return candidate;
}
const local = (env: Record<string, string>) =>
  importable(candidateOf({ name: "x", command: "npx", env }));
const remote = (headers: Record<string, string>) =>
  importable(candidateOf({ name: "x", type: "http", url: "https://a.example/mcp", headers }));

describe("storableCredential — ce que le coffre peut recevoir", () => {
  it("commande locale : variables d'environnement littérales", () => {
    expect(storableCredential(local({ GITHUB_TOKEN: "ghp_FAUX", OTHER: "v" }))).toEqual({
      ok: true,
      credential: { kind: "env", env: { GITHUB_TOKEN: "ghp_FAUX", OTHER: "v" } },
    });
  });

  it("serveur distant : en-têtes tels quels (aucun « Bearer » ajouté)", () => {
    expect(storableCredential(remote({ Authorization: "Basic abc", "X-Api-Key": "k" }))).toEqual({
      ok: true,
      credential: { kind: "headers", headers: { Authorization: "Basic abc", "X-Api-Key": "k" } },
    });
  });

  it("une référence ${VAR} n'est jamais rangée (elle n'est pas une valeur)", () => {
    expect(storableCredential(local({ A: "${A}", B: "x" }))).toEqual({
      ok: true,
      credential: { kind: "env", env: { B: "x" } },
    });
    expect(storableCredential(remote({ Authorization: "Bearer ${TOKEN}" }))).toEqual({
      ok: true,
      credential: undefined,
    });
  });

  it("sans secret, ou plugin : rien à ranger", () => {
    expect(storableCredential(local({}))).toEqual({ ok: true, credential: undefined });
    const plugin = importable(
      pluginCandidateOf({ plugin: "p@m", installPath: "/x" }, { kind: "inside", segments: ["p"] }),
    );
    expect(storableCredential(plugin)).toEqual({ ok: true, credential: undefined });
  });

  it.each([
    ["nom de variable invalide", () => local({ "mon-nom": "x" })],
    ["valeur de variable avec un caractère de contrôle", () => local({ A: "a\u0007b" })],
    [
      "trop de variables",
      () =>
        local(
          Object.fromEntries(
            Array.from({ length: MAX_ENVIRONMENT_VARIABLES + 1 }, (_v, i) => [`V${i}`, "x"]),
          ),
        ),
    ],
    ["nom d'en-tête invalide", () => remote({ "X Key": "x" })],
    ["valeur d'en-tête avec un caractère de contrôle", () => remote({ Authorization: "a\nb" })],
  ])("%s : refusé, sans rien ranger", (_label, build) => {
    expect(storableCredential(build())).toEqual({ ok: false });
  });
});
