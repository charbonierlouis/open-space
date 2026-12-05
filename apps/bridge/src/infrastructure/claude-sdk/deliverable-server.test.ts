import { describe, expect, it } from "vitest";
import {
  DECLARE_DELIVERABLE_DESCRIPTION,
  createDeliverableServer,
  deliverableToolHandler,
} from "./deliverable-server";

describe("deliverableToolHandler", () => {
  it("transmet l'entrée brute au cœur et confirme l'enregistrement", async () => {
    const seen: unknown[] = [];
    const handle = deliverableToolHandler((input) => {
      seen.push(input);
      return { accepted: true };
    });
    const result = await handle({ path: "plan.md", title: "Plan" });
    expect(seen).toEqual([{ path: "plan.md", title: "Plan" }]);
    expect(result.isError).toBeFalsy();
  });

  it("un refus revient à l'agent comme erreur d'outil lisible", async () => {
    const result = await deliverableToolHandler(() => ({
      accepted: false,
      message: "Ce fichier est protégé.",
    }))({ path: ".env" });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Ce fichier est protégé." }]);
  });

  it("une exception du cœur devient une erreur d'outil, sans trace", async () => {
    const result = await deliverableToolHandler(() => {
      throw new Error("/home/u/secret/stack");
    })({ path: "a.md" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});

describe("createDeliverableServer", () => {
  const server = createDeliverableServer(() => ({ accepted: true }));
  const registered = (server.instance as unknown as { _registeredTools: Record<string, unknown> })
    ._registeredTools;

  it("serveur MCP en processus open_space_deliverables avec le seul outil declare_deliverable", () => {
    expect(server).toMatchObject({ type: "sdk", name: "open_space_deliverables" });
    expect(Object.keys(registered)).toEqual(["declare_deliverable"]);
  });

  it("la description dit que l'outil sert à mettre en avant un fichier livré", () => {
    expect(DECLARE_DELIVERABLE_DESCRIPTION).toMatch(/mettre en avant/i);
    expect(DECLARE_DELIVERABLE_DESCRIPTION).toMatch(/livr/i);
  });
});
