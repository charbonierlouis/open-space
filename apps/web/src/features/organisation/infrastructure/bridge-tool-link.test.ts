import { MAX_COMPANY_TOOLS, MAX_TOOL_LINK_MESSAGE_LENGTH } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import type { ToolLinkNotice } from "../application/tool-link-bridge";
import { BridgeToolLink } from "./bridge-tool-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
}

describe("BridgeToolLink", () => {
  let channel: FakeChannel;
  let link: BridgeToolLink;
  let notices: ToolLinkNotice[];

  beforeEach(() => {
    channel = new FakeChannel();
    link = new BridgeToolLink(channel);
    notices = [];
    link.subscribe((n) => notices.push(n));
  });

  describe("tool.link : demande de liaison", () => {
    it("envoie la référence de l'outil, sans rien d'autre", () => {
      expect(link.link(toolFixture())).toBe(true);
      expect(channel.posted).toEqual([
        {
          type: "tool.link",
          tool: {
            kind: "connector",
            id: "docs",
            name: "Documentation",
            transport: "http",
            url: "https://docs.example.com/mcp",
          },
        },
      ]);
    });

    it("renvoie false quand le canal refuse (ordinateur non relié)", () => {
      channel.open = false;
      expect(link.link(toolFixture())).toBe(false);
    });

    describe("méthode de connexion (v19)", () => {
      const posted = () => channel.posted.map((m) => m.method);

      it("envoie `method` à un assistant v19", () => {
        link = new BridgeToolLink(channel, () => 19);
        link.link(toolFixture(), "access_key");
        expect(posted()).toEqual(["access_key"]);
      });

      it("n'envoie pas `method` à un assistant plus ancien ni de version inconnue", () => {
        for (const version of [12, 18, null]) {
          channel.posted.length = 0;
          link = new BridgeToolLink(channel, () => version);
          expect(link.link(toolFixture(), "access_key")).toBe(true);
          expect(channel.posted[0]).not.toHaveProperty("method");
        }
      });

      it("n'ajoute pas `method` quand aucune méthode n'est demandée", () => {
        link = new BridgeToolLink(channel, () => 19);
        link.link(toolFixture());
        expect(channel.posted[0]).not.toHaveProperty("method");
      });
    });

    it("n'envoie rien pour un outil incomplet", () => {
      expect(link.link(toolFixture({ url: undefined }))).toBe(false);
      expect(channel.posted).toEqual([]);
    });
  });

  describe("tools.check : état des outils", () => {
    it("envoie les références de la liste", () => {
      expect(link.check([toolFixture(), toolFixture({ id: "autre", name: "Autre" })])).toBe(true);
      expect(channel.posted[0]).toMatchObject({
        type: "tools.check",
        tools: [{ id: "docs" }, { id: "autre" }],
      });
    });

    it("une liste vide n'envoie rien (rien à vérifier)", () => {
      expect(link.check([])).toBe(true);
      expect(channel.posted).toEqual([]);
    });

    it(`ne dépasse pas ${MAX_COMPANY_TOOLS} outils`, () => {
      const tools = Array.from({ length: MAX_COMPANY_TOOLS + 5 }, (_, i) =>
        toolFixture({ id: `t${i}`, name: `T${i}` }),
      );
      link.check(tools);
      expect((channel.posted[0]?.tools as unknown[]).length).toBe(MAX_COMPANY_TOOLS);
    });

    it("renvoie false quand le canal refuse", () => {
      channel.open = false;
      expect(link.check([toolFixture()])).toBe(false);
    });
  });

  describe("notices entrantes", () => {
    it("traduit tool.status", () => {
      channel.receive({ type: "tool.status", toolId: "docs", status: "linked" });
      expect(notices).toEqual([{ type: "status", report: { toolId: "docs", status: "linked" } }]);
    });

    it("garde le message du bridge, borné", () => {
      channel.receive({
        type: "tool.status",
        toolId: "docs",
        status: "awaiting_local_approval",
        message: "x".repeat(MAX_TOOL_LINK_MESSAGE_LENGTH + 50),
      });
      const [notice] = notices;
      expect(notice?.type === "status" && notice.report.message?.length).toBe(
        MAX_TOOL_LINK_MESSAGE_LENGTH,
      );
    });

    it.each([
      ["statut inconnu", { toolId: "docs", status: "ok" }],
      ["statut absent", { toolId: "docs" }],
      ["identifiant invalide", { toolId: "Pas un slug", status: "linked" }],
      ["identifiant absent", { status: "linked" }],
    ])("ignore tool.status invalide : %s", (_name, fields) => {
      channel.receive({ type: "tool.status", ...fields });
      expect(notices).toEqual([]);
    });

    it("un message non textuel est ignoré, l'état reste valide", () => {
      channel.receive({ type: "tool.status", toolId: "docs", status: "expired", message: 42 });
      expect(notices).toEqual([{ type: "status", report: { toolId: "docs", status: "expired" } }]);
    });

    it("traduit tools.checked, en écartant les états invalides", () => {
      channel.receive({
        type: "tools.checked",
        tools: [
          { toolId: "docs", status: "linked" },
          { toolId: "x", status: "bizarre" },
          "n'importe quoi",
          { toolId: "slack", status: "unlinked" },
        ],
      });
      expect(notices).toEqual([
        {
          type: "checked",
          reports: [
            { toolId: "docs", status: "linked" },
            { toolId: "slack", status: "unlinked" },
          ],
        },
      ]);
    });

    it("tools.checked illisible (pas une liste) : ignoré", () => {
      channel.receive({ type: "tools.checked", tools: "non" });
      expect(notices).toEqual([]);
    });

    it("task.started avec des outils indisponibles : notice unavailable", () => {
      channel.receive({
        type: "task.started",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        unavailableTools: [{ toolId: "slack", status: "unlinked" }],
      });
      expect(notices).toEqual([
        {
          type: "unavailable",
          taskId: "t1",
          reports: [{ toolId: "slack", status: "unlinked" }],
        },
      ]);
    });

    it("task.started sans outil indisponible (absent, vide, illisible) : aucune notice", () => {
      channel.receive({ type: "task.started", taskId: "t1", agentId: "a1", attemptId: "x1" });
      channel.receive({
        type: "task.started",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        unavailableTools: [],
      });
      channel.receive({
        type: "task.started",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        unavailableTools: "non",
      });
      expect(notices).toEqual([]);
    });

    it("ignore un message rejoué (ancien) et les types sans rapport", () => {
      channel.receive({ type: "tool.status", toolId: "docs", status: "linked" }, true);
      channel.receive({ type: "bridge.heartbeat" });
      expect(notices).toEqual([]);
    });

    it("signale la perte de la liaison", () => {
      channel.unlink();
      expect(notices).toEqual([{ type: "unlinked" }]);
    });
  });

  it("accepte le statut « connecting » d'un tool.status", () => {
    channel.receive({ type: "tool.status", toolId: "docs", status: "connecting", message: "x" });
    expect(notices).toEqual([
      { type: "status", report: { toolId: "docs", status: "connecting", message: "x" } },
    ]);
  });
});
