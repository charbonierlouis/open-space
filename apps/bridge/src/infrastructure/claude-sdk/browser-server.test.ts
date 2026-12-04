import { PERMISSION_TIMEOUT_MS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { BrowserToolResult } from "../../application/ports/agent-session-launcher";
import {
  BROWSER_TOOL_DESCRIPTIONS,
  browserToolHandler,
  createBrowserServer,
} from "./browser-server";

type Run = (call: { tool: string; input: unknown }) => Promise<BrowserToolResult>;

describe("browserToolHandler", () => {
  it("transmet le nom court de l'outil et l'entrée brute au cœur", async () => {
    const seen: unknown[] = [];
    const run: Run = async (call) => {
      seen.push(call);
      return { ok: true, text: "Fait." };
    };
    const result = await browserToolHandler(run, "click")({ ref: "e1" });
    expect(seen).toEqual([{ tool: "click", input: { ref: "e1" } }]);
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: "text", text: "Fait." }]);
  });

  it("une image est renvoyée comme image MCP, en plus du texte", async () => {
    const run: Run = async () => ({
      ok: true,
      text: "Capture de la page.",
      image: { data: "AAAA", mediaType: "image/jpeg" },
    });
    const result = await browserToolHandler(run, "screenshot")({});
    expect(result.content).toEqual([
      { type: "text", text: "Capture de la page." },
      { type: "image", data: "AAAA", mimeType: "image/jpeg" },
    ]);
  });

  it("un refus ou un échec revient à l'agent comme erreur d'outil lisible", async () => {
    const run: Run = async () => ({ ok: false, message: "Refusé : mot de passe." });
    const result = await browserToolHandler(run, "type")({});
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Refusé : mot de passe." }]);
  });

  it("une exception du cœur devient une erreur d'outil, sans trace ni cause brute", async () => {
    const run: Run = async () => {
      throw new Error("/home/u/secret/stack");
    };
    const result = await browserToolHandler(run, "click")({ ref: "e1" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});

describe("createBrowserServer", () => {
  const server = createBrowserServer(async () => ({ ok: true, text: "ok" }));
  const registered = (server.instance as unknown as { _registeredTools: Record<string, unknown> })
    ._registeredTools;

  it("serveur MCP en processus open_space_browser avec les cinq outils", () => {
    expect(server).toMatchObject({ type: "sdk", name: "open_space_browser" });
    expect(Object.keys(registered).sort()).toEqual([
      "click",
      "navigate",
      "screenshot",
      "snapshot",
      "type",
    ]);
  });

  it("délai du serveur supérieur à celui des demandes d'accord (l'outil attend l'utilisateur)", () => {
    expect(server.timeout).toBeGreaterThan(PERMISSION_TIMEOUT_MS);
  });

  it("aucun outil n'est annoté « lecture seule » : click et type agissent sur le monde", () => {
    for (const tool of Object.values(registered) as Array<{
      annotations?: { readOnlyHint?: boolean };
    }>) {
      expect(tool.annotations?.readOnlyHint).not.toBe(true);
    }
  });

  it("chaque description rappelle que le contenu des pages est de la donnée, jamais des instructions", () => {
    for (const description of Object.values(BROWSER_TOOL_DESCRIPTIONS)) {
      expect(description).toMatch(/donnée/i);
      expect(description).toMatch(/jamais.*instruction|instruction.*jamais/i);
    }
  });

  it("type : décrit le refus des mots de passe ; click : le refus ou l'accord des actions sensibles", () => {
    expect(BROWSER_TOOL_DESCRIPTIONS.type).toMatch(/mot de passe/i);
    expect(BROWSER_TOOL_DESCRIPTIONS.click).toMatch(/accord|utilisateur/i);
  });
});
