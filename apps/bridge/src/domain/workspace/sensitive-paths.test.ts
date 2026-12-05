import { describe, expect, it } from "vitest";
import { isSensitivePath, isSensitiveSegment } from "./sensitive-paths";

describe("isSensitiveSegment", () => {
  it.each([
    ".env",
    ".env.local",
    ".env.production",
    ".ENV",
    "id_rsa",
    "id_ed25519",
    "id_rsa.pub",
    "cert.pem",
    "server.KEY",
    "store.p12",
    "store.pfx",
    "app.jks",
    "app.keystore",
    "vault.kdbx",
    ".npmrc",
    ".netrc",
    ".pypirc",
    ".pgpass",
    ".htpasswd",
    ".git",
    ".ssh",
    ".gnupg",
    ".aws",
    ".GIT",
    ".git-credentials",
    ".envrc",
    ".kube",
    ".docker",
    "credentials",
    "prod.tfstate",
    "terraform.tfstate.backup",
    ".terraformrc",
  ])("« %s » est sensible", (segment) => {
    expect(isSensitiveSegment(segment)).toBe(true);
  });

  it.each([
    "index.html",
    "README.md",
    "environment.md",
    "env.ts",
    "gitignore",
    ".gitignore",
    "key.txt",
    "monkey",
  ])("« %s » ne l'est pas", (segment) => {
    expect(isSensitiveSegment(segment)).toBe(false);
  });
});

describe("isSensitivePath", () => {
  it("un segment sensible à n'importe quelle profondeur suffit", () => {
    expect(isSensitivePath([".git", "config"])).toBe(true);
    expect(isSensitivePath(["a", ".ssh", "known_hosts"])).toBe(true);
    expect(isSensitivePath(["a", "b", ".env"])).toBe(true);
    expect(isSensitivePath(["a", "x.pem"])).toBe(true);
  });

  it("un dossier au nom de fichier sensible l'est aussi (chaque segment est testé)", () => {
    expect(isSensitivePath([".env", "notes.md"])).toBe(true);
  });

  it("un chemin ordinaire ne l'est pas", () => {
    expect(isSensitivePath(["docs", "plan.md"])).toBe(false);
    expect(isSensitivePath([])).toBe(false);
  });
});
