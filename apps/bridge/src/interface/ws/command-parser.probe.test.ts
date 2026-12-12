import { MAX_TOOL_URL_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const parse = (message: unknown) => parseAppCommand(JSON.stringify(message));

describe("tools.probe (#192)", () => {
  it("commande lisible : requestId et url, rien d'autre", () => {
    expect(
      parse({
        type: "tools.probe",
        requestId: "probe-1",
        url: "https://x.test/mcp",
        extra: "ignoré",
      }),
    ).toEqual({
      ok: true,
      command: { kind: "probeTool", requestId: "probe-1", url: "https://x.test/mcp" },
    });
  });

  it("transmet l'adresse telle quelle (les règles sont jugées par le domaine)", () => {
    expect(parse({ type: "tools.probe", requestId: "r", url: "http://mcp.example/x" })).toEqual({
      ok: true,
      command: { kind: "probeTool", requestId: "r", url: "http://mcp.example/x" },
    });
  });

  it.each(["", "a b", "a".repeat(65), 7, null, undefined])(
    "requestId %j illisible : error, sans requestId",
    (requestId) => {
      expect(parse({ type: "tools.probe", requestId, url: "https://x.test/" })).toEqual({
        ok: false,
        error: "tools.probe : requestId invalide",
      });
    },
  );

  it.each([
    "",
    42,
    null,
    undefined,
    ["https://x.test/"],
    { href: "https://x.test/" },
    "a".repeat(MAX_TOOL_URL_LENGTH + 1),
  ])(
    "url %j qui n'est pas une chaîne de 1 à MAX_TOOL_URL_LENGTH caractères : error avec requestId",
    (url) => {
      expect(parse({ type: "tools.probe", requestId: "probe-1", url })).toEqual({
        ok: false,
        error: "tools.probe : url invalide",
        requestId: "probe-1",
      });
    },
  );

  it("url de la longueur maximale : acceptée", () => {
    const url = "a".repeat(MAX_TOOL_URL_LENGTH);
    expect(parse({ type: "tools.probe", requestId: "r", url })).toEqual({
      ok: true,
      command: { kind: "probeTool", requestId: "r", url },
    });
  });
});
