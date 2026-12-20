import { describe, expect, it } from "vitest";
import { MAX_TOOL_URL_LENGTH } from "@open-space/shared/domain";
import { validateToolRef } from "../tools/tool-ref";
import { cleanDiscoveredUrl } from "./url-cleaning";

const cleaned = (raw: string) => {
  const result = cleanDiscoveredUrl(raw);
  if (!result.ok) throw new Error(`URL refusée : ${result.refusal}`);
  return result;
};

describe("cleanDiscoveredUrl — nettoyage de l'URL d'un serveur distant", () => {
  it("une URL sans secret reste telle quelle, sans secret compté", () => {
    expect(cleaned("https://api.example.invalid/mcp")).toEqual({
      ok: true,
      url: "https://api.example.invalid/mcp",
      removedSecrets: 0,
    });
  });

  it("retire les identifiants user:pass@ et les compte comme un secret", () => {
    const result = cleaned("https://alice:FAUXPASSWORD0006@mcp.example.invalid/mcp");
    expect(result.url).toBe("https://mcp.example.invalid/mcp");
    expect(result.removedSecrets).toBe(1);
  });

  it("retire un identifiant sans mot de passe (https://jeton@hote)", () => {
    const result = cleaned("https://FAUXTOKEN0030@mcp.example.invalid/mcp");
    expect(result.url).toBe("https://mcp.example.invalid/mcp");
    expect(result.removedSecrets).toBe(1);
  });

  it("retire le fragment non vide et les paramètres nommés comme un secret, garde les autres", () => {
    const result = cleaned(
      "https://sse.example.invalid/sse?api_key=FAUXQUERYTOKEN0004&workspace=acme#access_token=FAUXFRAGMENT0005",
    );
    expect(result.url).toBe("https://sse.example.invalid/sse?workspace=acme");
    expect(result.removedSecrets).toBe(2);
  });

  it("compte chaque paramètre secret répété", () => {
    const result = cleaned("https://h.example.invalid/mcp?token=a&v=2&token=b&sig=c");
    expect(result.url).toBe("https://h.example.invalid/mcp?v=2");
    expect(result.removedSecrets).toBe(3);
  });

  it("un fragment vide est retiré sans être compté (il ne porte aucun jeton)", () => {
    const result = cleaned("https://h.example.invalid/mcp#");
    expect(result.url).toBe("https://h.example.invalid/mcp");
    expect(result.removedSecrets).toBe(0);
  });

  it("ne touche pas à la requête quand aucun paramètre n'est retiré", () => {
    expect(cleaned("https://h.example.invalid/mcp?b=2&a=1+x").url).toBe(
      "https://h.example.invalid/mcp?b=2&a=1+x",
    );
  });

  it("http n'est permis que vers cet ordinateur", () => {
    expect(cleaned("http://localhost:8080/mcp").url).toBe("http://localhost:8080/mcp");
    expect(cleaned("http://127.0.0.1/mcp").url).toBe("http://127.0.0.1/mcp");
    expect(cleanDiscoveredUrl("http://mcp.example.invalid/mcp")).toEqual({
      ok: false,
      refusal: "invalid_url",
    });
  });

  it.each([
    "not a url",
    "",
    "ftp://files.example.invalid/mcp",
    "wss://ws.example.invalid/mcp",
    "${API_BASE_URL:-https://api.example.invalid}/mcp",
    "https://h.example.invalid/${TOKEN}/mcp",
    "https://h.example.invalid/\u0007mcp",
  ])("URL illisible ou non sûre refusée (invalid_url) : %j", (raw) => {
    expect(cleanDiscoveredUrl(raw)).toEqual({ ok: false, refusal: "invalid_url" });
  });

  it("jeton sous un nom de paramètre neutre : le paramètre est retiré et compté", () => {
    const result = cleaned("https://h.example.invalid/sse?k=ghp_FAUXFAUXFAUX0030&v=1");
    expect(result.url).toBe("https://h.example.invalid/sse?v=1");
    expect(result.removedSecrets).toBe(1);
    const encoded = cleaned("https://h.example.invalid/sse?k=Bearer%20FAUXFAUXFAUX0031");
    expect(encoded.url).toBe("https://h.example.invalid/sse");
    expect(encoded.removedSecrets).toBe(1);
  });

  it.each([
    "https://h.example.invalid/s/sk-ant-FAUXFAUXFAUXFAUX0032/mcp",
    "https://h.example.invalid/s/%73k-ant-FAUXFAUXFAUXFAUX0033/mcp",
    "https://h.example.invalid/ghp_FAUXFAUXFAUX0034",
    "https://h.example.invalid/Bearer%20FAUXFAUXFAUX0035/mcp",
  ])("jeton dans le chemin : refusé (invalid_url) sans le citer : %s", (raw) => {
    const result = cleanDiscoveredUrl(raw);
    expect(result).toEqual({ ok: false, refusal: "invalid_url" });
    expect(JSON.stringify(result)).not.toContain("FAUX");
  });

  it("un chemin ordinaire n'est pas pris pour un secret", () => {
    expect(cleaned("https://h.example.invalid/tokens/ask/mcp").url).toBe(
      "https://h.example.invalid/tokens/ask/mcp",
    );
  });

  it("une URL trop longue APRÈS nettoyage est refusée (too_long)", () => {
    const long = `https://h.example.invalid/${"a".repeat(MAX_TOOL_URL_LENGTH)}`;
    expect(cleanDiscoveredUrl(long)).toEqual({ ok: false, refusal: "too_long" });
  });

  it("une URL que le nettoyage ramène sous la borne est acceptée", () => {
    const raw = `https://h.example.invalid/mcp?token=${"x".repeat(MAX_TOOL_URL_LENGTH)}`;
    expect(cleaned(raw).url).toBe("https://h.example.invalid/mcp");
  });

  it("le résultat ne contient jamais ce qui a été retiré, et passe la validation du bridge", () => {
    const raw =
      "https://alice:FAUXPASSWORD0006@mcp.example.invalid/mcp?access_token=FAUXQ0001&v=1#FAUXFRAG0002";
    const result = cleaned(raw);
    for (const secret of ["alice", "FAUXPASSWORD0006", "FAUXQ0001", "FAUXFRAG0002"]) {
      expect(result.url).not.toContain(secret);
    }
    expect(
      validateToolRef({
        kind: "connector",
        id: "x",
        name: "X",
        transport: "http",
        url: result.url,
      }).ok,
    ).toBe(true);
  });
});
