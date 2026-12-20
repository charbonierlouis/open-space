import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONSENT_CSP } from "./electron-consent-window";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../assets/consent");
const read = (file: string) => readFileSync(path.join(dir, file), "utf8");

describe("page locale d'accord (fichiers embarqués)", () => {
  const html = read("consent.html");
  const renderer = read("consent-renderer.js");

  it("porte la même politique de sécurité de contenu que l'adapter", () => {
    expect(html).toContain(`content="${CONSENT_CSP}"`);
  });

  it("n'a ni script en ligne, ni gestionnaire d'événement en ligne, ni ressource distante", () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    expect(html).not.toMatch(/https?:\/\//);
  });

  it("insère le texte de la demande avec textContent, jamais en HTML", () => {
    expect(renderer).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
    expect(renderer).not.toMatch(/console\./);
  });

  it("clé déjà rangée : le libellé de la clé dit « garder la clé rangée » (#148)", () => {
    expect(html).toMatch(/<label id="key-label" for="key">[^<]*aucune clé/);
    expect(renderer).toContain("request.storedCredential");
    expect(renderer).toContain("garder la clé rangée");
    expect(renderer).toContain('$("key-label").textContent');
  });

  it("clé rangée : le libellé annonce aussi le geste « - » pour la supprimer (#148)", () => {
    expect(renderer).toContain("- : la supprimer");
  });

  it("les champs de saisie secrets sont masqués", () => {
    expect(html).toMatch(/id="key"\s+type="password"/);
    expect(renderer).toContain('value.type = "password"');
  });

  it("saisie du client OAuth (#286) : identifiant en clair, secret masqué", () => {
    expect(html).toMatch(/id="oauth-client"/);
    expect(html).toMatch(/id="client-id"\s+type="text"/);
    expect(html).toMatch(/id="client-secret"\s+type="password"/);
    expect(renderer).toContain('request.collects === "oauth_client"');
    expect(renderer).toMatch(/clientId: \$\("client-id"\)\.value/);
    expect(renderer).toMatch(/clientSecret: \$\("client-secret"\)\.value/);
  });
});
