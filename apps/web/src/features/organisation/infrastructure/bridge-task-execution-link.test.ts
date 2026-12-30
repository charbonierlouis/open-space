import { MAX_EVENT_TEXT_LENGTH, MAX_REPLAYED_FINISHES } from "@open-space/shared/contracts";
import {
  MISSING_VERDICT_COMMENT,
  SKILL_LEVELS_PROTOCOL_VERSION,
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { assignmentFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { MAX_DISPATCH_CAPACITY, type ExecutionNotice } from "../application/task-execution";
import {
  BridgeTaskExecutionLink,
  type ChannelLike,
  type ChannelMessage,
  toExecutionNotice,
} from "./bridge-task-execution-link";
import { toSessionToolRefs } from "./session-tool-ref";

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

const USAGE = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.5,
  durationMs: 6,
  numTurns: 7,
};

describe("BridgeTaskExecutionLink : outils à demander selon la version négociée (#69)", () => {
  const withList = () => {
    const base = assignmentFixture("t1");
    return { ...base, agent: { ...base.agent, requestableTools: ["Edit", "Bash"] } };
  };
  const launchAt = (version: number | null, assignment = withList()) => {
    const channel = new FakeChannel();
    new BridgeTaskExecutionLink(channel, () => version).launch(assignment);
    return channel.posted[0] as unknown as { agent: Record<string, unknown> };
  };

  it("envoie la liste à un bridge de version 18 ou plus", () => {
    expect(REQUESTABLE_TOOLS_PROTOCOL_VERSION).toBe(18);
    expect(launchAt(18).agent.requestableTools).toEqual(["Edit", "Bash"]);
    expect(launchAt(PROTOCOL_VERSION).agent.requestableTools).toEqual(["Edit", "Bash"]);
  });

  it("envoie aussi une liste vide : « rien à demander » est une restriction", () => {
    const base = assignmentFixture("t1");
    const closed = { ...base, agent: { ...base.agent, requestableTools: [] } };
    expect(launchAt(18, closed).agent.requestableTools).toEqual([]);
  });

  it("ne l'envoie pas à un bridge plus ancien (il refuserait le champ) ni sans version connue", () => {
    for (const version of [17, 12, null]) {
      expect(launchAt(version).agent).not.toHaveProperty("requestableTools");
    }
  });

  it("n'invente pas de liste pour un agent d'avant #69", () => {
    expect(launchAt(18, assignmentFixture("t1") as never).agent).not.toHaveProperty(
      "requestableTools",
    );
  });

  it("l'assignation part quand même vers un bridge ancien (disponibilité)", () => {
    const channel = new FakeChannel();
    expect(new BridgeTaskExecutionLink(channel, () => 17).launch(withList())).toBe(true);
  });
});

describe("BridgeTaskExecutionLink : plus de niveaux par connecteur (#290)", () => {
  it("n'envoie jamais connectorLevels, quelle que soit la version négociée", () => {
    const base = assignmentFixture("t1");
    const assignment = {
      ...base,
      agent: { ...base.agent, connectorLevels: { atlassian: "auto" } },
    };
    for (const version of [27, PROTOCOL_VERSION, 21, 20, null]) {
      const channel = new FakeChannel();
      new BridgeTaskExecutionLink(channel, () => version).launch(assignment as never);
      expect(channel.posted[0]!.agent).not.toHaveProperty("connectorLevels");
    }
  });
});

describe("BridgeTaskExecutionLink", () => {
  let channel: FakeChannel;
  let link: BridgeTaskExecutionLink;
  let notices: ExecutionNotice[];

  beforeEach(() => {
    channel = new FakeChannel();
    link = new BridgeTaskExecutionLink(channel);
    notices = [];
    link.subscribe((n) => notices.push(n));
  });

  describe("lancement", () => {
    /** Contenu de `task.assign` : l'affectation, ses outils convertis en références du protocole. */
    const wireOf = (assignment: ReturnType<typeof assignmentFixture>) => {
      const { tools, ...wire } = assignment;
      return tools.length === 0 ? wire : { ...wire, tools: toSessionToolRefs(tools) };
    };

    it("transmet la sorte d'étape dans task.assign", () => {
      const assignment = { ...assignmentFixture("t1"), stepKind: "check" as const };
      link.launch(assignment);
      expect(channel.posted).toEqual([{ type: "task.assign", ...wireOf(assignment) }]);
    });

    it("traduit l'affectation en task.assign", () => {
      const assignment = assignmentFixture("t1");
      expect(link.launch(assignment)).toBe(true);
      expect(channel.posted).toEqual([{ type: "task.assign", ...wireOf(assignment) }]);
    });

    it("envoie au bridge le modèle de l'agent, alias ou identifiant personnalisé, sans le réécrire (#125)", () => {
      for (const model of ["opus", "", "modele-hors-liste"]) {
        channel.posted.length = 0;
        const base = assignmentFixture("t1");
        link.launch({ ...base, agent: { ...base.agent, model } });
        expect(channel.posted[0]).toMatchObject({ agent: { model } });
      }
    });

    it("transmet les outils effectifs de l'agent, champ par champ (#117)", () => {
      const assignment = assignmentFixture("t1", {
        tools: [{ id: "docs", kind: "plugin", name: "Documentation", path: "plugins/docs" }],
      });
      link.launch(assignment);
      expect(channel.posted[0]).toMatchObject({
        tools: [{ kind: "plugin", id: "docs", name: "Documentation", path: "plugins/docs" }],
      });
    });

    it("un agent sans outil (le CEO) : pas de champ tools", () => {
      link.launch(assignmentFixture("t1", { tools: [] }));
      expect(channel.posted[0]).not.toHaveProperty("tools");
    });

    it("ne laisse fuir aucun champ inconnu d'un outil", () => {
      const tool = { ...toolFixture(), token: "s3cret" } as never;
      link.launch(assignmentFixture("t1", { tools: [tool] }));
      expect(JSON.stringify(channel.posted[0])).not.toContain("s3cret");
    });

    it("ne laisse fuir aucun champ inconnu de l'affectation", () => {
      const assignment = { ...assignmentFixture("t1"), futur: "x" } as never;
      link.launch(assignment);
      expect(channel.posted[0]).not.toHaveProperty("futur");
    });

    it("garde la sorte d'étape quand elle existe, et n'en invente pas sinon", () => {
      link.launch(assignmentFixture("t1"));
      link.launch({ ...assignmentFixture("t2"), stepKind: "work" });
      expect(channel.posted[0]).not.toHaveProperty("stepKind");
      expect(channel.posted[1]).toMatchObject({ stepKind: "work" });
    });

    it("renvoie false quand le canal refuse (déconnecté)", () => {
      channel.open = false;
      expect(link.launch(assignmentFixture("t1"))).toBe(false);
    });
  });

  describe("notices entrantes", () => {
    it("traduit task.started", () => {
      channel.receive({ type: "task.started", taskId: "t1", agentId: "a1", attemptId: "x1" });
      expect(notices).toEqual([{ type: "started", taskId: "t1", agentId: "a1", attemptId: "x1" }]);
    });

    it("écarte un task.started sans identifiants valides", () => {
      channel.receive({ type: "task.started", taskId: "t1", agentId: "a1" });
      channel.receive({ type: "task.started", taskId: 1, agentId: "a1", attemptId: "x" });
      channel.receive({ type: "task.started", taskId: "", agentId: "a1", attemptId: "x" });
      expect(notices).toEqual([]);
    });

    it("traduit task.completed (truncated → resultTruncated)", () => {
      channel.receive({
        type: "task.completed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        result: "fini",
        truncated: true,
        usage: USAGE,
      });
      expect(notices).toEqual([
        {
          type: "completed",
          taskId: "t1",
          agentId: "a1",
          attemptId: "x1",
          result: "fini",
          resultTruncated: true,
          usage: USAGE,
        },
      ]);
    });

    describe("verdict d'étape", () => {
      const completed = { type: "task.completed", taskId: "t1", agentId: "a1", attemptId: "x1" };
      const receive = (extra: Record<string, unknown>) =>
        channel.receive({ ...completed, result: "r", truncated: false, usage: USAGE, ...extra });
      const verdictOf = () => (notices[0] as { verdict?: unknown }).verdict;

      it("sans verdict : pas de champ verdict (étape de travail)", () => {
        receive({});
        expect(notices[0]).not.toHaveProperty("verdict");
      });

      it("transmet un verdict bien formé", () => {
        receive({ verdict: { outcome: "ok", comment: "Bon.", missing: false } });
        expect(verdictOf()).toEqual({ outcome: "ok", comment: "Bon.", missing: false });
      });

      it("un verdict mal formé devient un KO manquant, jamais un OK", () => {
        receive({ verdict: { outcome: "ok", comment: "Bon.", missing: true } });
        expect(verdictOf()).toEqual({
          outcome: "ko",
          comment: MISSING_VERDICT_COMMENT,
          missing: true,
        });
      });

      it("le verdict d'un snapshot rejoué est lu de la même façon", () => {
        channel.receive({
          type: "bridge.snapshot",
          capacity: 1,
          running: [],
          finished: [{ ...completed, result: "r", truncated: false, usage: USAGE, verdict: "oui" }],
        });
        const [snapshot] = notices as unknown as { finished: { verdict?: unknown }[] }[];
        expect(snapshot!.finished[0]!.verdict).toEqual({
          outcome: "ko",
          comment: MISSING_VERDICT_COMMENT,
          missing: true,
        });
      });
    });

    describe("livrables (#124)", () => {
      const completed = {
        type: "task.completed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        result: "r",
        truncated: false,
        usage: USAGE,
      };
      const report = { path: "docs/plan.md", title: "Plan", bytes: 12, origin: "created" };
      const deliverablesOf = (notice: unknown) =>
        (notice as { deliverables?: unknown[] }).deliverables;

      it("sans livrables : pas de champ", () => {
        channel.receive(completed);
        expect(notices[0]).not.toHaveProperty("deliverables");
        expect(notices[0]).not.toHaveProperty("deliverablesTruncated");
      });

      it("transmet les livrables au relais, sans l'indicateur de troncature (non utilisé)", () => {
        channel.receive({ ...completed, deliverables: [report], deliverablesTruncated: true });
        expect(notices[0]).toMatchObject({ deliverables: [report] });
        expect(notices[0]).not.toHaveProperty("deliverablesTruncated");
      });

      it("ne retransmet que les quatre champs de métadonnées : jamais de contenu", () => {
        channel.receive({
          ...completed,
          deliverables: [{ ...report, content: "SECRET", data: "SECRET" }],
        });
        expect(deliverablesOf(notices[0])).toEqual([report]);
        expect(JSON.stringify(notices)).not.toContain("SECRET");
      });

      it("écarte les entrées mal formées sans perdre la fin de tâche", () => {
        channel.receive({
          ...completed,
          deliverables: [3, null, { path: "a.md" }, { ...report, bytes: "12" }, report],
        });
        expect(notices).toHaveLength(1);
        expect(deliverablesOf(notices[0])).toEqual([report]);
      });

      it("borne le nombre d'entrées relayées", () => {
        channel.receive({
          ...completed,
          deliverables: Array.from({ length: 500 }, (_, i) => ({ ...report, path: `f${i}.md` })),
        });
        expect(deliverablesOf(notices[0])!.length).toBeLessThanOrEqual(100);
      });

      it("un rejeu bridge.snapshot porte aussi les livrables des fins", () => {
        channel.receive({
          type: "bridge.snapshot",
          capacity: 1,
          running: [],
          finished: [{ ...completed, deliverables: [report], deliverablesTruncated: false }],
        });
        const [snapshot] = notices as unknown as { finished: unknown[] }[];
        expect(snapshot!.finished[0]).toMatchObject({ deliverables: [report] });
        expect(snapshot!.finished[0]).not.toHaveProperty("deliverablesTruncated");
      });
    });

    it("coupe un résultat démesuré et le marque tronqué", () => {
      channel.receive({
        type: "task.completed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        result: "r".repeat(MAX_EVENT_TEXT_LENGTH + 1),
        truncated: false,
        usage: USAGE,
      });
      const [n] = notices as { result: string; resultTruncated: boolean }[];
      expect(n!.result).toHaveLength(MAX_EVENT_TEXT_LENGTH);
      expect(n!.resultTruncated).toBe(true);
    });

    it("écarte un task.completed dont l'usage, le résultat ou les identifiants sont invalides", () => {
      const base = { type: "task.completed", taskId: "t1", agentId: "a1", attemptId: "x1" };
      channel.receive({ ...base, result: "ok", truncated: false });
      channel.receive({
        ...base,
        result: "ok",
        truncated: false,
        usage: { ...USAGE, costUsd: "1" },
      });
      channel.receive({
        ...base,
        result: "ok",
        truncated: false,
        usage: { ...USAGE, numTurns: -1 },
      });
      channel.receive({ ...base, result: 3, truncated: false, usage: USAGE });
      channel.receive({
        ...base,
        attemptId: undefined,
        result: "ok",
        truncated: false,
        usage: USAGE,
      });
      expect(notices).toEqual([]);
    });

    it("traduit task.failed, avec ou sans usage", () => {
      const base = {
        type: "task.failed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        reason: "interrupted",
        message: "stop",
      };
      channel.receive(base);
      channel.receive({ ...base, usage: USAGE });
      expect(notices).toEqual([
        {
          type: "failed",
          taskId: "t1",
          agentId: "a1",
          attemptId: "x1",
          reason: "interrupted",
          message: "stop",
          usage: null,
        },
        {
          type: "failed",
          taskId: "t1",
          agentId: "a1",
          attemptId: "x1",
          reason: "interrupted",
          message: "stop",
          usage: USAGE,
        },
      ]);
    });

    it("traite un usage invalide d'un task.failed comme absent (la fin reste relayée)", () => {
      channel.receive({
        type: "task.failed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        reason: "execution_error",
        message: "m",
        usage: { inputTokens: "beaucoup" },
      });
      expect(notices).toMatchObject([{ type: "failed", usage: null }]);
    });

    it("traduit task.failed usage_limit (#15), sinon la fin serait rejetée", () => {
      channel.receive({
        type: "task.failed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        reason: "usage_limit",
        message: "limite",
      });
      expect(notices).toMatchObject([{ type: "failed", reason: "usage_limit" }]);
    });

    it("traduit task.failed not_signed_in (#216) : Claude n'est pas connecté, sinon la fin serait rejetée", () => {
      channel.receive({
        type: "task.failed",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        reason: "not_signed_in",
        message: "Claude n'est pas connecté sur cet ordinateur",
      });
      expect(notices).toMatchObject([{ type: "failed", reason: "not_signed_in" }]);
    });

    it("écarte un task.failed à la raison inconnue ou au message absent", () => {
      const base = { type: "task.failed", taskId: "t1", agentId: "a1", attemptId: "x1" };
      channel.receive({ ...base, reason: "magie", message: "m" });
      channel.receive({ ...base, reason: "interrupted" });
      expect(notices).toEqual([]);
    });

    it("traduit task.rejected et écarte une raison inconnue", () => {
      const base = {
        type: "task.rejected",
        taskId: "t1",
        agentId: "a1",
        attemptId: "x1",
        message: "occupé",
      };
      channel.receive({ ...base, reason: "agent_busy" });
      channel.receive({ ...base, reason: "inconnue" });
      expect(notices).toEqual([
        {
          type: "rejected",
          taskId: "t1",
          agentId: "a1",
          attemptId: "x1",
          reason: "agent_busy",
          message: "occupé",
        },
      ]);
    });

    const snapshotBase = {
      type: "bridge.snapshot",
      capacity: 3,
      running: [{ taskId: "t1", agentId: "a1", attemptId: "x1", activity: "thinking" }],
      finished: [
        {
          type: "task.completed",
          taskId: "t2",
          agentId: "a2",
          attemptId: "x2",
          result: "ok",
          truncated: false,
          usage: USAGE,
        },
        {
          type: "task.failed",
          taskId: "t3",
          agentId: "a3",
          attemptId: "x3",
          reason: "max_turns",
          message: "trop",
        },
      ],
    };

    it("traduit bridge.snapshot (capacité, sessions, fins rejouées dans l'ordre)", () => {
      channel.receive(snapshotBase);
      expect(notices).toEqual([
        {
          type: "snapshot",
          capacity: 3,
          running: [{ taskId: "t1", agentId: "a1", attemptId: "x1" }],
          finished: [
            {
              type: "completed",
              taskId: "t2",
              agentId: "a2",
              attemptId: "x2",
              result: "ok",
              resultTruncated: false,
              usage: USAGE,
            },
            {
              type: "failed",
              taskId: "t3",
              agentId: "a3",
              attemptId: "x3",
              reason: "max_turns",
              message: "trop",
              usage: null,
            },
          ],
        },
      ]);
    });

    it("un snapshot rejoué par le canal est marqué replayed ; un snapshot frais ne l'est pas", () => {
      channel.receive(snapshotBase, true);
      channel.receive(snapshotBase);
      expect(notices).toMatchObject([{ type: "snapshot", replayed: true }, { type: "snapshot" }]);
      expect(notices[1]).not.toHaveProperty("replayed", true);
    });

    it("écarte du snapshot les entrées invalides, sans écarter le snapshot", () => {
      channel.receive({
        ...snapshotBase,
        running: [{ taskId: "t1" }, "x", null, snapshotBase.running[0]],
        finished: [{ type: "task.started" }, { type: "task.failed", taskId: "t9" }, "x"],
      });
      expect(notices).toEqual([
        {
          type: "snapshot",
          capacity: 3,
          running: [{ taskId: "t1", agentId: "a1", attemptId: "x1" }],
          finished: [],
        },
      ]);
    });

    it("borne les listes du snapshot", () => {
      const running = Array.from({ length: 300 }, (_, i) => ({
        taskId: `t${i}`,
        agentId: `a${i}`,
        attemptId: "x",
        activity: "idle",
      }));
      const finished = Array.from({ length: 300 }, (_, i) => ({
        type: "task.failed",
        taskId: `f${i}`,
        agentId: "a",
        attemptId: "x",
        reason: "interrupted",
        message: "m",
      }));
      channel.receive({ ...snapshotBase, running, finished });
      const [n] = notices as unknown as { running: unknown[]; finished: { taskId: string }[] }[];
      // Autant que le plafond de capacité de la répartition : aucune session vivante ne manque dans `alive`.
      expect(n!.running).toHaveLength(MAX_DISPATCH_CAPACITY);
      expect(n!.finished).toHaveLength(MAX_REPLAYED_FINISHES);
      // Les plus récentes sont gardées (le bridge envoie de la plus ancienne à la plus récente).
      expect(n!.finished.at(-1)!.taskId).toBe("f299");
    });

    it("écarte un snapshot sans capacité valide ou aux listes absentes", () => {
      channel.receive({ ...snapshotBase, capacity: 0 });
      channel.receive({ ...snapshotBase, capacity: 1.5 });
      channel.receive({ ...snapshotBase, capacity: "3" });
      channel.receive({ ...snapshotBase, running: undefined });
      channel.receive({ ...snapshotBase, finished: "non" });
      expect(notices).toEqual([]);
    });

    it("traduit la perte du canal et ignore les messages sans rapport", () => {
      channel.unlink();
      channel.receive({ type: "agent.status", agentId: "a1", activity: "idle" });
      channel.receive({ type: "error", message: "x" });
      expect(notices).toEqual([{ type: "unlinked" }]);
    });
  });

  it("le désabonnement se propage au canal", () => {
    const seen: ExecutionNotice[] = [];
    const off = link.subscribe((n) => seen.push(n));
    off();
    channel.unlink();
    expect(seen).toEqual([]);
  });
});

describe("BridgeTaskExecutionLink : niveaux par skill selon la version négociée (#209)", () => {
  const withSkills = (agentExtra: object = { skillLevels: { deploy: "auto" } }) => {
    const base = assignmentFixture("t1");
    return { ...base, agent: { ...base.agent, ...agentExtra } };
  };
  const launchAt = (version: number | null, assignment: object = withSkills()) => {
    const channel = new FakeChannel();
    new BridgeTaskExecutionLink(channel, () => version).launch(assignment as never);
    return channel.posted[0] as unknown as { agent: Record<string, unknown> };
  };

  it("envoie les niveaux à un bridge de version 22 ou plus", () => {
    expect(SKILL_LEVELS_PROTOCOL_VERSION).toBe(22);
    expect(launchAt(22).agent.skillLevels).toEqual({ deploy: "auto" });
    expect(launchAt(PROTOCOL_VERSION).agent.skillLevels).toEqual({ deploy: "auto" });
  });

  it("ne les envoie pas à un bridge v21 ou plus ancien, ni sans version connue", () => {
    for (const version of [21, 20, 12, null]) {
      expect(launchAt(version).agent).not.toHaveProperty("skillLevels");
    }
  });

  it("un agent sans réglage envoie des niveaux vides à un bridge v22", () => {
    expect(launchAt(22, assignmentFixture("t1")).agent.skillLevels).toEqual({});
  });
});

describe("BridgeTaskExecutionLink : contexte d'organisation selon la version négociée (#212)", () => {
  const organisation = {
    offices: [{ officeId: "office-1", name: "Open Space" }],
    team: [{ agentId: "agent-1", name: "Ada", role: "Dev", officeId: "office-1" }],
    sourceDepth: 0,
    remainingTaskCreations: 5,
  };
  const launchAt = (version: number | null, assignment: object) => {
    const channel = new FakeChannel();
    new BridgeTaskExecutionLink(channel, () => version).launch(assignment as never);
    return channel.posted[0] as unknown as Record<string, unknown>;
  };
  const withContext = () => ({ ...assignmentFixture("t1"), organisation });

  it("envoie le contexte à un bridge de version 23 ou plus", () => {
    expect(AGENT_ACTIONS_PROTOCOL_VERSION).toBe(23);
    expect(launchAt(23, withContext()).organisation).toEqual(organisation);
    expect(launchAt(PROTOCOL_VERSION, withContext()).organisation).toEqual(organisation);
  });

  it("ne l'envoie pas à un bridge v22 ou plus ancien, ni sans version connue", () => {
    for (const version of [22, 21, 12, null]) {
      expect(launchAt(version, withContext())).not.toHaveProperty("organisation");
    }
  });

  it("n'envoie rien quand l'affectation n'en porte pas (profondeur maximale, budget épuisé)", () => {
    expect(launchAt(23, assignmentFixture("t1"))).not.toHaveProperty("organisation");
  });
});

describe("BridgeTaskExecutionLink : catalogue des workflows selon la version négociée (#213)", () => {
  const workflows = {
    catalog: [
      {
        workflowId: "wf-1",
        name: "Rédiger puis relire",
        description: "",
        stepCount: 2,
        agentIds: ["agent-1"],
        needsRepair: false,
      },
    ],
    truncated: false,
    remainingWorkflowCreations: 2,
    remainingWorkflowStarts: 5,
  };
  const base = {
    offices: [{ officeId: "office-1", name: "Open Space" }],
    team: [{ agentId: "agent-1", name: "Ada", role: "Dev", officeId: "office-1" }],
    sourceDepth: 0,
    remainingTaskCreations: 5,
  };
  const launchAt = (version: number | null) => {
    const channel = new FakeChannel();
    new BridgeTaskExecutionLink(channel, () => version).launch({
      ...assignmentFixture("t1"),
      organisation: { ...base, workflows },
    } as never);
    return channel.posted[0] as unknown as { organisation?: Record<string, unknown> };
  };

  it("envoie le catalogue à un bridge de version 24 ou plus", () => {
    expect(AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION).toBe(24);
    expect(launchAt(24).organisation).toEqual({ ...base, workflows });
    expect(launchAt(PROTOCOL_VERSION).organisation).toEqual({ ...base, workflows });
  });

  it("à un bridge v23, n'envoie que le contexte des tâches (il refuserait le champ)", () => {
    const { organisation } = launchAt(23);
    expect(organisation).toEqual(base);
    expect(organisation).not.toHaveProperty("workflows");
  });

  it("ne l'envoie pas plus loin : pas de contexte avant la v23, ni sans version connue", () => {
    for (const version of [22, 12, null]) {
      expect(launchAt(version)).not.toHaveProperty("organisation");
    }
  });

  it("recopie le catalogue champ par champ", () => {
    const channel = new FakeChannel();
    new BridgeTaskExecutionLink(channel, () => 24).launch({
      ...assignmentFixture("t1"),
      organisation: {
        ...base,
        workflows: {
          ...workflows,
          extra: 1,
          catalog: [{ ...workflows.catalog[0], secret: "x" }],
        },
      },
    } as never);
    const sent = channel.posted[0] as unknown as { organisation: { workflows: unknown } };
    expect(sent.organisation.workflows).toEqual(workflows);
  });
});

describe("pause et reprise (#423)", () => {
  const ref = { taskId: "t1", agentId: "a1", attemptId: "at1" };

  it("traduit la pause, le refus d'une reprise et les tâches en pause de l'instantané", () => {
    expect(toExecutionNotice({ type: "task.paused", ...ref })).toEqual({ type: "paused", ...ref });
    expect(toExecutionNotice({ type: "task.paused", taskId: "t1" })).toBeNull();
    const refusal = { type: "task.control_rejected", taskId: "t1", attemptId: "at1", reason: "x" };
    expect(toExecutionNotice({ ...refusal, command: "resume" })).toEqual({
      type: "resume_refused",
      taskId: "t1",
      attemptId: "at1",
    });
    expect(toExecutionNotice({ ...refusal, command: "pause" })).toBeNull();
    // La tâche tourne déjà : rétablir la pause libérerait sa place à tort.
    expect(toExecutionNotice({ ...refusal, command: "resume", reason: "not_paused" })).toBeNull();
    const snapshot = { type: "bridge.snapshot", capacity: 1, running: [], finished: [] };
    expect(toExecutionNotice({ ...snapshot, paused: [ref, { taskId: 3 }] })).toMatchObject({
      paused: [ref],
    });
    expect(toExecutionNotice(snapshot)).not.toHaveProperty("paused");
  });

  it("envoie task.resume avec les mêmes champs que task.assign, sans consigne", () => {
    const sent: { type: string }[] = [];
    const link = new BridgeTaskExecutionLink(
      { subscribe: () => () => {}, post: (message) => sent.push(message) > 0 },
      () => 35,
    );
    const assignment = assignmentFixture("t1");
    const { prompt, stepKind, ...resumption } = { stepKind: undefined, ...assignment };
    expect(link.resume(resumption)).toBe(true);
    link.launch(assignment);
    const [resume, assign] = sent as Record<string, unknown>[];
    expect(resume).toEqual({
      ...Object.fromEntries(Object.entries(assign!).filter(([key]) => key !== "prompt")),
      type: "task.resume",
    });
    expect([prompt, stepKind]).toEqual([assign!.prompt, undefined]);
  });
});

describe("BridgeTaskExecutionLink : commande refusée par l'ordinateur (#466)", () => {
  let channel: FakeChannel;
  let link: BridgeTaskExecutionLink;
  let notices: ExecutionNotice[];

  beforeEach(() => {
    channel = new FakeChannel();
    link = new BridgeTaskExecutionLink(channel);
    notices = [];
    link.subscribe((notice) => notices.push(notice));
  });

  const REF = { taskId: "t1", agentId: "agent-1", attemptId: "attempt-t1" };
  const refusal = { type: "error", message: "commande invalide : prompt requis", taskId: "t1" };
  const rejections = () => notices.filter((notice) => notice.type === "rejected");

  it("relie l'error à la tentative envoyée", () => {
    link.launch(assignmentFixture("t1"));
    channel.receive(refusal);
    expect(notices).toEqual([
      {
        type: "rejected",
        ...REF,
        reason: "invalid_command",
        message: "commande invalide : prompt requis",
      },
    ]);
  });

  it("choisit la tentative de la tâche refusée parmi plusieurs envois", () => {
    link.launch(assignmentFixture("t1"));
    link.launch(assignmentFixture("t2"));
    channel.receive({ ...refusal, taskId: "t2" });
    expect(notices).toMatchObject([{ taskId: "t2", attemptId: "attempt-t2" }]);
  });

  it("tronque un motif trop long", () => {
    link.launch(assignmentFixture("t1"));
    channel.receive({ ...refusal, message: "x".repeat(MAX_EVENT_TEXT_LENGTH + 10) });
    expect(notices).toMatchObject([{ message: "x".repeat(MAX_EVENT_TEXT_LENGTH) }]);
  });

  it("ignore un error avec requestId, pour une tâche inconnue, sans taskId ou sans message", () => {
    link.launch(assignmentFixture("t1"));
    channel.receive({ ...refusal, requestId: "r1" });
    channel.receive({ ...refusal, taskId: "autre" });
    channel.receive({ type: "error", message: "x" });
    channel.receive({ type: "error", taskId: "t1" });
    expect(notices).toEqual([]);
  });

  it("ignore un second error", () => {
    link.launch(assignmentFixture("t1"));
    channel.receive(refusal);
    channel.receive(refusal);
    expect(rejections()).toHaveLength(1);
  });

  it("ne retient rien quand la commande n'est pas partie", () => {
    channel.open = false;
    link.launch(assignmentFixture("t1"));
    channel.receive(refusal);
    expect(notices).toEqual([]);
  });

  it.each([
    ["task.started", { type: "task.started", ...REF }],
    [
      "task.completed",
      { type: "task.completed", ...REF, result: "ok", truncated: false, usage: USAGE },
    ],
    ["task.failed", { type: "task.failed", ...REF, reason: "interrupted", message: "m" }],
    ["task.question", { type: "task.question", ...REF, question: "?" }],
    ["task.rejected", { type: "task.rejected", ...REF, reason: "agent_busy", message: "m" }],
    ["task.paused", { type: "task.paused", ...REF }],
    ["un snapshot qui l'annonce en pause", { ...snapshotOf({ paused: [REF] }) }],
    ["un snapshot qui l'annonce en cours", { ...snapshotOf({ running: [REF] }) }],
    [
      "un snapshot qui annonce sa fin",
      {
        ...snapshotOf({
          finished: [{ type: "task.failed", ...REF, reason: "interrupted", message: "m" }],
        }),
      },
    ],
  ])("oublie l'envoi après %s", (_label, message) => {
    link.launch(assignmentFixture("t1"));
    channel.receive(message);
    const seen = notices.length;
    channel.receive(refusal);
    expect(notices).toHaveLength(seen);
  });

  it("garde l'envoi en attente quand la fin reçue est celle d'une ancienne tentative", () => {
    link.launch(assignmentFixture("t1"));
    channel.receive(
      snapshotOf({
        finished: [
          { type: "task.failed", ...REF, attemptId: "avant", reason: "interrupted", message: "m" },
        ],
      }),
    );
    channel.receive(refusal);
    expect(rejections()).toMatchObject([{ attemptId: "attempt-t1" }]);
  });

  it("oublie les envois quand le lien est perdu", () => {
    link.launch(assignmentFixture("t1"));
    channel.unlink();
    channel.receive(refusal);
    expect(rejections()).toEqual([]);
  });
});

function snapshotOf(content: {
  paused?: readonly unknown[];
  running?: readonly unknown[];
  finished?: readonly unknown[];
}): ChannelMessage {
  return { type: "bridge.snapshot", capacity: 3, running: [], finished: [], ...content };
}
