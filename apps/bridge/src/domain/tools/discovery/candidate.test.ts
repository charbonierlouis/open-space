import { TOOL_CONTROL_CHARACTERS as CONTROL } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  MAX_DISCOVERED_SECRET_COUNT,
  MAX_TOOL_COMMAND_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_URL_LENGTH,
} from "@open-space/shared/domain";
import { validateToolRef } from "../tool-ref";
import { candidateOf, type ImportCandidate } from "./candidate";
import type { ServerDeclaration } from "./server-declaration";

const declare = (over: Partial<ServerDeclaration> = {}): ServerDeclaration => ({
  name: "github",
  ...over,
});

function importable(candidate: ImportCandidate | undefined) {
  if (!candidate?.importable) throw new Error(`candidat refusé : ${JSON.stringify(candidate)}`);
  return candidate;
}
function refused(candidate: ImportCandidate | undefined) {
  if (!candidate || candidate.importable) throw new Error("candidat accepté à tort");
  return candidate;
}

describe("candidateOf — transports", () => {
  it("type absent avec commande : stdio ; command et args réunis", () => {
    const candidate = importable(
      candidateOf(declare({ command: "npx", args: ["-y", "@acme/mcp@1.0.0"] })),
    );
    expect(candidate.ref).toEqual({
      kind: "connector",
      name: "github",
      transport: "stdio",
      command: "npx -y @acme/mcp@1.0.0",
    });
    expect(candidate.secretCount).toBe(0);
    expect(candidate.key).toBe("connector|stdio|npx -y @acme/mcp@1.0.0");
  });

  it("type « stdio » explicite, sans args", () => {
    const candidate = importable(candidateOf(declare({ type: "stdio", command: "node" })));
    expect(candidate.ref).toMatchObject({ transport: "stdio", command: "node" });
  });

  it("http, sse et streamable-http (lu comme http)", () => {
    const http = importable(candidateOf(declare({ type: "http", url: "https://a.example/mcp" })));
    const streamable = importable(
      candidateOf(declare({ type: "streamable-http", url: "https://a.example/mcp" })),
    );
    const sse = importable(candidateOf(declare({ type: "sse", url: "https://a.example/sse" })));
    expect(http.ref).toMatchObject({ transport: "http", url: "https://a.example/mcp" });
    expect(streamable.ref).toMatchObject({ transport: "http" });
    expect(streamable.key).toBe(http.key);
    expect(sse.ref).toMatchObject({ transport: "sse", url: "https://a.example/sse" });
    expect(sse.key).not.toBe(http.key);
  });

  it("sans type ni commande mais avec une URL : lu comme http", () => {
    const candidate = importable(candidateOf(declare({ url: "https://a.example/mcp" })));
    expect(candidate.ref).toMatchObject({ transport: "http" });
  });

  it("un serveur « sdk » (interne à une application) est ignoré, pas listé", () => {
    expect(candidateOf(declare({ type: "sdk" }))).toBeUndefined();
  });

  it.each(["ws", "ftp", "grpc"])("transport « %s » : unsupported_transport", (type) => {
    const candidate = refused(candidateOf(declare({ type, url: "wss://a.example/mcp" })));
    expect(candidate).toMatchObject({
      refusal: "unsupported_transport",
      kind: "connector",
      name: "github",
    });
    expect(candidate).not.toHaveProperty("transport");
  });

  it("headersHelper (commande shell produisant des en-têtes) : headers_helper, transport conservé", () => {
    const candidate = refused(
      candidateOf(declare({ type: "http", url: "https://a.example/mcp", hasHeadersHelper: true })),
    );
    expect(candidate).toMatchObject({ refusal: "headers_helper", transport: "http" });
  });

  it("headersHelper sur une commande locale : sans effet", () => {
    expect(
      importable(candidateOf(declare({ command: "node", hasHeadersHelper: true }))).importable,
    ).toBe(true);
  });

  it.each<[string, Partial<ServerDeclaration>]>([
    ["ni commande ni URL", {}],
    ["stdio sans commande", { type: "stdio" }],
    ["http sans URL", { type: "http" }],
    ["champ du mauvais type", { command: "npx", malformed: true }],
  ])("déclaration mal formée (%s) : invalid_entry", (_label, over) => {
    expect(refused(candidateOf(declare(over))).refusal).toBe("invalid_entry");
  });
});

describe("candidateOf — refus de la commande et de l'URL", () => {
  it("secret dans les arguments : secret_in_args, sans la valeur", () => {
    const candidate = refused(
      candidateOf(
        declare({ command: "npx", args: ["--token", "ghp_FAUXFAUXFAUXFAUXFAUXFAUX0007"] }),
      ),
    );
    expect(candidate.refusal).toBe("secret_in_args");
    expect(JSON.stringify(candidate)).not.toContain("FAUX");
  });

  it("métacaractère dans les arguments : shell_metacharacter", () => {
    expect(refused(candidateOf(declare({ command: "sh", args: ["-c", "a | b"] }))).refusal).toBe(
      "shell_metacharacter",
    );
  });

  it("URL illisible : invalid_url ; trop longue : too_long", () => {
    expect(refused(candidateOf(declare({ type: "http", url: "not a url" }))).refusal).toBe(
      "invalid_url",
    );
    expect(
      refused(
        candidateOf(
          declare({ type: "http", url: `https://a.example/${"a".repeat(MAX_TOOL_URL_LENGTH)}` }),
        ),
      ).refusal,
    ).toBe("too_long");
    expect(
      refused(candidateOf(declare({ command: "npx", args: ["a".repeat(MAX_TOOL_COMMAND_LENGTH)] })))
        .refusal,
    ).toBe("too_long");
  });

  it("${VAR} dans l'URL n'est jamais remplacée : invalid_url", () => {
    expect(
      refused(candidateOf(declare({ type: "http", url: "${API_BASE_URL:-https://a.example}/mcp" })))
        .refusal,
    ).toBe("invalid_url");
  });

  it("une entrée refusée ne porte NI commande, NI URL, NI chemin", () => {
    const candidate = refused(
      candidateOf(declare({ command: "sh", args: ["-c", "a | b"], env: { A: "valeur" } })),
    );
    expect(Object.keys(candidate).sort()).toEqual(
      [
        "importable",
        "key",
        "kind",
        "name",
        "refusal",
        "secretCount",
        "secrets",
        "transport",
      ].sort(),
    );
  });
});

describe("candidateOf — séparation et comptage des secrets", () => {
  it("stdio : env mis à part, compté, jamais dans la référence", () => {
    const candidate = importable(
      candidateOf(
        declare({
          command: "npx",
          args: ["-y", "x"],
          env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_FAUX0001", OTHER: "v2" },
        }),
      ),
    );
    expect(candidate.secretCount).toBe(2);
    expect(candidate.secrets.env).toEqual({
      GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_FAUX0001",
      OTHER: "v2",
    });
    expect(JSON.stringify(candidate.ref)).not.toContain("FAUX");
    expect(JSON.stringify(candidate.ref)).not.toContain("GITHUB_PERSONAL");
  });

  it("distant : headers mis à part et comptés", () => {
    const candidate = importable(
      candidateOf(
        declare({
          type: "http",
          url: "https://a.example/mcp",
          headers: { Authorization: "Bearer sk-FAUX0002", "X-Api-Key": "xoxb-FAUX0003" },
        }),
      ),
    );
    expect(candidate.secretCount).toBe(2);
    expect(candidate.secrets.headers).toEqual({
      Authorization: "Bearer sk-FAUX0002",
      "X-Api-Key": "xoxb-FAUX0003",
    });
    expect(JSON.stringify(candidate.ref)).not.toContain("FAUX");
  });

  it("une référence ${VAR} dans env ou headers compte comme un secret et n'est jamais remplacée", () => {
    const remote = importable(
      candidateOf(
        declare({
          type: "http",
          url: "https://a.example/mcp",
          headers: { Authorization: "Bearer ${TEAM_TOKEN}" },
        }),
      ),
    );
    expect(remote.secretCount).toBe(1);
    expect(remote.secrets.headers.Authorization).toBe("Bearer ${TEAM_TOKEN}");
    const local = importable(
      candidateOf(declare({ command: "npx", env: { ACME_TOKEN: "${ACME_TOKEN}" } })),
    );
    expect(local.secretCount).toBe(1);
    expect(local.secrets.env.ACME_TOKEN).toBe("${ACME_TOKEN}");
  });

  it("l'URL est nettoyée et ses parties retirées sont comptées avec les en-têtes", () => {
    const candidate = importable(
      candidateOf(
        declare({
          type: "sse",
          url: "https://alice:FAUXPASSWORD@a.example/sse?api_key=FAUXQ&workspace=acme#FAUXFRAG",
          headers: { Authorization: "Bearer x" },
        }),
      ),
    );
    expect(candidate.ref).toMatchObject({ url: "https://a.example/sse?workspace=acme" });
    expect(candidate.secretCount).toBe(4);
    expect(JSON.stringify(candidate.ref)).not.toContain("FAUX");
    expect(candidate.key).toBe("connector|url|https://a.example/sse?workspace=acme");
  });

  it("seuls les secrets utiles à la sorte sont comptés : env d'un serveur distant, headers d'une commande", () => {
    const remote = importable(
      candidateOf(declare({ type: "http", url: "https://a.example/mcp", env: { A: "b" } })),
    );
    expect(remote.secretCount).toBe(0);
    const local = importable(candidateOf(declare({ command: "node", headers: { A: "b" } })));
    expect(local.secretCount).toBe(0);
  });

  it("une entrée refusée compte aussi ses secrets (le site en informe l'utilisateur)", () => {
    const candidate = refused(
      candidateOf(declare({ command: "sh", args: ["-c", "a|b"], env: { A: "1", B: "2" } })),
    );
    expect(candidate.secretCount).toBe(2);
  });

  it("le compte est plafonné", () => {
    const env = Object.fromEntries(
      Array.from({ length: MAX_DISCOVERED_SECRET_COUNT + 20 }, (_v, i) => [`V${i}`, "x"]),
    );
    expect(importable(candidateOf(declare({ command: "node", env }))).secretCount).toBe(
      MAX_DISCOVERED_SECRET_COUNT,
    );
  });
});

describe("candidateOf — nom", () => {
  it("rogné, neutralisé et coupé à la longueur maximale", () => {
    const candidate = importable(
      candidateOf(declare({ name: `  a\u0007${"b".repeat(200)} `, command: "node" })),
    );
    expect(candidate.ref.name.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
    expect(candidate.ref.name).not.toMatch(CONTROL);
    expect(candidate.ref.name.startsWith("a[U+0007]")).toBe(true);
  });

  it("un nom vide reçoit un nom par défaut", () => {
    expect(importable(candidateOf(declare({ name: "  ", command: "node" }))).ref.name).not.toBe("");
  });

  it("toute référence importable passe la validation locale du bridge (avec un identifiant)", () => {
    const candidates = [
      candidateOf(declare({ name: "Mon serveur", command: "node", args: ["/Users/alice/s.js"] })),
      candidateOf(declare({ type: "http", url: "https://a.example/mcp?v=1" })),
    ];
    for (const candidate of candidates) {
      const ref = importable(candidate).ref;
      expect(validateToolRef({ ...ref, id: "mon-serveur" } as never).ok).toBe(true);
    }
  });
});
