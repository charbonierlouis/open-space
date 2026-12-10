import type { CeoDecision } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeCeoDecisionLink } from "../../../testing/fake-ceo-decision-link";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { flush } from "../../../testing/flush";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { SequentialIdGenerator } from "../../../testing/sequential-id-generator";
import { USER_CHOICE_REASON } from "../domain/ceo-decision";
import type { TaskView } from "../domain/task";
import { CeoDelegation } from "./ceo-delegation";
import type { OrganisationApi } from "./organisation-api";

type CeoDelegationApi = Pick<OrganisationApi, "listCeoTeam" | "assignTaskFromCeo">;

const ceoOffice = officeFixture({ id: "ceo-office", kind: "ceo", name: "Bureau du CEO" });
const studio = officeFixture({ id: "studio", name: "Studio Web", slot: { x: 1, y: 0 } });
const api = officeFixture({ id: "api", name: "API", slot: { x: 2, y: 0 } });
const ceo = agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "ceo-office" });
const camille = agentFixture({
  id: "camille",
  name: "Camille",
  role: "Dév front",
  officeId: "studio",
});
const boris = agentFixture({ id: "boris", name: "Boris", role: "Dév back", officeId: "api" });

const brief = (id: string) => ({ id, title: `Tâche ${id}`, description: `Détail ${id}` });
const withCeo = (id: string) =>
  taskFixture({
    id,
    title: `Tâche ${id}`,
    description: `Détail ${id}`,
    officeId: "ceo-office",
    agentId: "ceo",
  });

const assign: CeoDecision = { kind: "assign", agentId: "camille", reason: "Elle fait du front." };

describe("CeoDelegation (décision du CEO côté navigateur)", () => {
  let server: FakeOrganisationApi;
  let link: FakeCeoDecisionLink;
  let delegation: CeoDelegation;
  let assigned: TaskView[];
  let auto: boolean;
  let stop: () => void;

  const entry = (taskId: string) => delegation.getState().requests[taskId];
  const decided = (n: number, taskId: string, decision: CeoDecision = assign) =>
    link.emit({ type: "decided", requestId: `req-${n}`, taskId, decision });

  beforeEach(() => {
    server = new FakeOrganisationApi({
      offices: [ceoOffice, studio, api],
      agents: [ceo, camille, boris],
      tasks: [withCeo("t1"), withCeo("t2")],
    });
    link = new FakeCeoDecisionLink();
    assigned = [];
    auto = false;
    delegation = new CeoDelegation({
      api: server,
      link,
      ids: new SequentialIdGenerator("req"),
      autoAssign: () => auto,
      onAssigned: (task) => assigned.push(task),
    });
    stop = delegation.start();
  });

  describe("demander au CEO", () => {
    it("envoie ceo.decide avec la tâche et l'équipe, et affiche « réfléchit »", async () => {
      delegation.request(brief("t1"));
      expect(entry("t1")?.phase).toBe("queued");
      await flush();
      expect(link.sent).toHaveLength(1);
      expect(link.sent[0]).toMatchObject({
        requestId: "req-1",
        task: { id: "t1", title: "Tâche t1", description: "Détail t1" },
        model: "",
      });
      expect(link.sent[0]!.team.map((member) => member.agentId)).toEqual(["camille", "boris"]);
      expect(entry("t1")?.phase).toBe("thinking");
    });

    it("traite ceo.thinking de façon idempotente", async () => {
      delegation.request(brief("t1"));
      await flush();
      link.emit({ type: "thinking", requestId: "req-1", taskId: "t1" });
      link.emit({ type: "thinking", requestId: "req-1", taskId: "t1" });
      expect(entry("t1")?.phase).toBe("thinking");
    });

    it("une seule demande à la fois : la suivante attend la fin de la première", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t1"]);
      expect(entry("t2")?.phase).toBe("queued");
      decided(1, "t1");
      await flush();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t1", "t2"]);
      expect(entry("t2")?.phase).toBe("thinking");
    });

    it("ignore une demande déjà en file ou en cours pour la même tâche", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t1"));
      await flush();
      delegation.request(brief("t1"));
      await flush();
      expect(link.sent).toHaveLength(1);
    });
  });

  describe("événements diffusés à tous les onglets (idempotence par requestId)", () => {
    it("ignore les événements d'un requestId inconnu (demande d'un autre onglet)", async () => {
      delegation.request(brief("t1"));
      await flush();
      decided(99, "t1");
      link.emit({
        type: "failed",
        requestId: "other",
        taskId: "t1",
        reason: "timeout",
        message: "",
      });
      expect(entry("t1")?.phase).toBe("thinking");
    });

    it("ignore un doublon de ceo.decided une fois la demande réglée", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      decided(1, "t1");
      await flush();
      decided(1, "t1");
      decided(1, "t2");
      expect(entry("t1")?.phase).toBe("proposal");
      expect(entry("t2")?.phase).toBe("thinking");
    });
  });

  describe("proposition", () => {
    it("assign : la proposition garde la décision et l'équipe (sans rien affecter)", async () => {
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1");
      expect(entry("t1")).toMatchObject({ phase: "proposal", decision: assign, error: null });
      expect(entry("t1")).toHaveProperty("team");
      expect(server.tasks[0]).toMatchObject({ officeId: "ceo-office", agentId: "ceo" });
    });

    it("hire : personne n'a le profil, rien n'est affecté même en mode direct", async () => {
      auto = true;
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1", {
        kind: "hire",
        suggestedRole: "Designer UI",
        reason: "Aucun profil design.",
      });
      await flush();
      expect(entry("t1")).toMatchObject({
        phase: "hire",
        suggestedRole: "Designer UI",
        reason: "Aucun profil design.",
      });
      expect(assigned).toEqual([]);
    });
  });

  describe("échecs", () => {
    it("ceo.failed : message par raison, et la file continue", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      link.emit({
        type: "failed",
        requestId: "req-1",
        taskId: "t1",
        reason: "invalid_decision",
        message: "?",
      });
      await flush();
      expect(entry("t1")).toMatchObject({ phase: "failed", failure: "invalid_decision" });
      expect(link.sent.map((request) => request.task.id)).toEqual(["t1", "t2"]);
    });

    it("ordinateur non relié : échec not_linked, rien n'est bloqué", async () => {
      link.linked = false;
      delegation.request(brief("t1"));
      await flush();
      expect(entry("t1")).toMatchObject({ phase: "failed", failure: "not_linked" });
      link.linked = true;
      delegation.request(brief("t2"));
      await flush();
      expect(entry("t2")?.phase).toBe("thinking");
    });

    it("équipe illisible : échec team_unavailable, rien n'est envoyé", async () => {
      server.readFailure = { kind: "unavailable" };
      delegation.request(brief("t1"));
      await flush();
      expect(entry("t1")).toMatchObject({ phase: "failed", failure: "team_unavailable" });
      expect(link.sent).toEqual([]);
    });

    it("liaison perdue pendant la décision : la demande en cours et celles en file échouent", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      link.emit({ type: "unlinked" });
      expect(entry("t1")).toMatchObject({ phase: "failed", failure: "not_linked" });
      expect(entry("t2")).toMatchObject({ phase: "failed", failure: "not_linked" });
    });

    it("« Redemander au CEO » repart d'un nouvel identifiant de demande", async () => {
      delegation.request(brief("t1"));
      await flush();
      link.emit({
        type: "failed",
        requestId: "req-1",
        taskId: "t1",
        reason: "timeout",
        message: "",
      });
      delegation.request(brief("t1"));
      await flush();
      expect(link.sent.map((request) => request.requestId)).toEqual(["req-1", "req-2"]);
      expect(entry("t1")?.phase).toBe("thinking");
    });
  });

  describe("accepter", () => {
    beforeEach(async () => {
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1", { ...assign, reformulatedPrompt: "Corrige le bouton sur mobile." });
    });

    it("confie la tâche à l'agent choisi : bureau de l'agent, trace de la décision", async () => {
      const result = await delegation.accept("t1");
      expect(result.ok).toBe(true);
      expect(server.tasks[0]).toMatchObject({
        officeId: "studio",
        agentId: "camille",
        status: "todo",
        ceoDecision: {
          agentId: "camille",
          reason: "Elle fait du front.",
          reformulatedPrompt: "Corrige le bouton sur mobile.",
        },
      });
      expect(entry("t1")).toMatchObject({ phase: "assigned", agentId: "camille", auto: false });
      expect(assigned.map((task) => task.id)).toEqual(["t1"]);
    });

    it("« Modifier » : la consigne éditée remplace la reformulation ; vide, elle est retirée", async () => {
      await delegation.accept("t1", "Version corrigée par moi.");
      expect(server.tasks[0]?.ceoDecision?.reformulatedPrompt).toBe("Version corrigée par moi.");
    });

    it("une consigne éditée vide retire la reformulation", async () => {
      await delegation.accept("t1", "   ");
      expect(server.tasks[0]?.ceoDecision?.reformulatedPrompt).toBeNull();
    });

    it("refuse une consigne trop longue sans appeler le serveur", async () => {
      const result = await delegation.accept("t1", "x".repeat(8001));
      expect(result).toMatchObject({ ok: false });
      expect(server.tasks[0]?.agentId).toBe("ceo");
      expect(entry("t1")?.phase).toBe("proposal");
    });

    it("un refus du serveur garde la proposition avec son message", async () => {
      server.taskFailure = {
        kind: "rejected",
        code: "task_not_editable",
        message: "Plus en attente.",
      };
      const result = await delegation.accept("t1");
      expect(result).toMatchObject({ ok: false, error: { message: "Plus en attente." } });
      expect(entry("t1")).toMatchObject({ phase: "proposal", error: "Plus en attente." });
      expect(assigned).toEqual([]);
    });

    it("une panne du serveur donne un message clair", async () => {
      server.taskFailure = { kind: "unavailable" };
      await delegation.accept("t1");
      expect(entry("t1")).toMatchObject({
        phase: "proposal",
        error: expect.stringContaining("serveur"),
      });
    });

    it("n'accepte que ce qui est proposé", async () => {
      expect(await delegation.accept("inconnue")).toMatchObject({ ok: false });
    });

    it("n'accepte qu'une fois : le second appel est refusé pendant l'affectation", async () => {
      const [first, second] = await Promise.all([delegation.accept("t1"), delegation.accept("t1")]);
      expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
      expect(assigned).toHaveLength(1);
    });
  });

  describe("réglage « Laisser le CEO confier directement »", () => {
    it("accepte tout seul la proposition, après validation par le serveur", async () => {
      auto = true;
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1");
      await flush();
      expect(entry("t1")).toMatchObject({ phase: "assigned", agentId: "camille", auto: true });
      expect(server.tasks[0]).toMatchObject({ officeId: "studio", agentId: "camille" });
      expect(assigned.map((task) => task.id)).toEqual(["t1"]);
    });

    it("si le serveur refuse, la proposition reste à confirmer, avec le message", async () => {
      auto = true;
      server.taskFailure = {
        kind: "rejected",
        code: "unknown_reference",
        message: "Agent introuvable.",
      };
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1");
      await flush();
      expect(entry("t1")).toMatchObject({ phase: "proposal", error: "Agent introuvable." });
    });

    it("la file continue pendant l'affectation automatique", async () => {
      auto = true;
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      decided(1, "t1");
      await flush();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t1", "t2"]);
    });
  });

  describe("choisir quelqu'un d'autre", () => {
    it("confie la tâche à l'agent choisi par l'utilisateur, avec une trace qui le dit", async () => {
      const result = await delegation.chooseOther("t1", "boris");
      expect(result.ok).toBe(true);
      expect(server.tasks[0]).toMatchObject({
        officeId: "api",
        agentId: "boris",
        ceoDecision: { agentId: "boris", reason: USER_CHOICE_REASON, source: "user" },
      });
      expect(assigned.map((task) => task.id)).toEqual(["t1"]);
    });

    it("sort de la proposition en cours", async () => {
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1");
      await delegation.chooseOther("t1", "boris");
      expect(entry("t1")).toMatchObject({ phase: "assigned", agentId: "boris", auto: false });
    });

    it("transmet le refus du serveur", async () => {
      server.taskFailure = {
        kind: "rejected",
        code: "agent_not_in_office",
        message: "Sans bureau.",
      };
      expect(await delegation.chooseOther("t1", "boris")).toMatchObject({
        ok: false,
        error: { message: "Sans bureau." },
      });
      expect(assigned).toEqual([]);
    });
  });

  describe("équipe", () => {
    it("lit l'équipe pour le choix manuel", async () => {
      const team = await delegation.team();
      expect(team.ok && team.value.map((member) => member.agentId)).toEqual(["camille", "boris"]);
    });
  });

  describe("résultats annoncés à l'interface (onOutcome)", () => {
    it("annonce une réponse : proposition, embauche, échec", async () => {
      const outcomes: string[] = [];
      delegation.onOutcome((outcome) => outcomes.push(`${outcome.type}:${outcome.entry.phase}`));
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      decided(1, "t1");
      await flush();
      link.emit({
        type: "failed",
        requestId: "req-2",
        taskId: "t2",
        reason: "timeout",
        message: "",
      });
      expect(outcomes).toEqual(["answered:proposal", "answered:failed"]);
    });

    it("annonce la liaison perdue pour chaque demande abandonnée", async () => {
      const outcomes: string[] = [];
      delegation.onOutcome((outcome) =>
        outcomes.push(`${outcome.entry.taskId}:${outcome.entry.phase}`),
      );
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      link.emit({ type: "unlinked" });
      expect(outcomes).toEqual(["t1:failed", "t2:failed"]);
    });

    it("annonce une tâche confiée, avec ou sans confirmation", async () => {
      const outcomes: string[] = [];
      delegation.onOutcome((outcome) =>
        outcomes.push(
          outcome.type === "assigned" ? `assigned:${outcome.entry.auto}` : outcome.type,
        ),
      );
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1");
      await delegation.accept("t1");
      await delegation.chooseOther("t2", "boris");
      auto = true;
      delegation.request(brief("t1"));
      await flush();
      decided(2, "t1");
      await flush();
      expect(outcomes).toEqual(["answered", "assigned:false", "answered", "assigned:true"]);
    });

    it("ne signale rien pour un événement ignoré, et l'arrêt d'écoute fonctionne", async () => {
      const outcomes: unknown[] = [];
      const off = delegation.onOutcome((outcome) => outcomes.push(outcome));
      decided(9, "t1");
      expect(outcomes).toEqual([]);
      off();
      delegation.request(brief("t1"));
      await flush();
      decided(1, "t1");
      expect(outcomes).toEqual([]);
    });
  });

  describe("fermer, observer", () => {
    it("« Fermer » retire l'entrée ; une réponse tardive d'une demande abandonnée libère la file", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      delegation.dismiss("t1");
      expect(entry("t1")).toBeUndefined();
      decided(1, "t1");
      await flush();
      expect(entry("t1")).toBeUndefined();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t1", "t2"]);
    });

    it("annuler une demande encore en file la retire sans l'envoyer", async () => {
      delegation.request(brief("t1"));
      delegation.request(brief("t2"));
      await flush();
      delegation.dismiss("t2");
      decided(1, "t1");
      await flush();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t1"]);
    });

    it("prévient les observateurs à chaque changement ; stop() arrête d'écouter", async () => {
      let calls = 0;
      delegation.subscribe(() => (calls += 1));
      delegation.request(brief("t1"));
      await flush();
      expect(calls).toBeGreaterThanOrEqual(2);
      stop();
      expect(link.listenerCount).toBe(0);
    });
  });

  describe("libération tardive de la file", () => {
    it("la lecture de l'équipe d'une demande abandonnée ne libère pas la demande en vol d'une autre", async () => {
      // La lecture de l'équipe de t1 traîne ; la liaison tombe (t1 échoue), t2 part, puis la
      // lecture de t1 se termine : t2 reste la demande active, t3 attend son tour.
      let finishFirstRead: () => void = () => {};
      let reads = 0;
      const slowTeam: CeoDelegationApi = {
        assignTaskFromCeo: (taskId, request) => server.assignTaskFromCeo(taskId, request),
        listCeoTeam: async () => {
          reads += 1;
          if (reads === 1) await new Promise<void>((resolve) => (finishFirstRead = resolve));
          return server.listCeoTeam();
        },
      };
      stop();
      delegation = new CeoDelegation({
        api: slowTeam,
        link,
        ids: new SequentialIdGenerator("req"),
        autoAssign: () => false,
        onAssigned: (task) => assigned.push(task),
      });
      stop = delegation.start();
      delegation.request(brief("t1"));
      link.emit({ type: "unlinked" });
      delegation.request(brief("t2"));
      await flush();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t2"]);

      finishFirstRead();
      await flush();
      delegation.request(brief("t3"));
      await flush();

      expect(link.sent.map((request) => request.task.id)).toEqual(["t2"]);
      expect(entry("t3")?.phase).toBe("queued");
      decided(1, "t2");
      await flush();
      expect(link.sent.map((request) => request.task.id)).toEqual(["t2", "t3"]);
    });
  });
  describe("pause de l'utilisation de Claude (#15)", () => {
    let paused: boolean;
    beforeEach(() => {
      paused = true;
      stop();
      delegation = new CeoDelegation({
        api: server,
        link,
        ids: new SequentialIdGenerator("req"),
        autoAssign: () => auto,
        onAssigned: (task) => assigned.push(task),
        gate: { isPaused: () => paused },
      });
      stop = delegation.start();
    });

    it("la demande attend la reprise, sans rien envoyer ni consommer d'identifiant", async () => {
      delegation.request(brief("t1"));
      await flush();
      expect(link.sent).toEqual([]);
      expect(entry("t1")).toMatchObject({ phase: "queued", paused: true });
    });

    it("repart seule à la reprise, avec le premier identifiant", async () => {
      delegation.request(brief("t1"));
      await flush();
      paused = false;
      delegation.resume();
      await flush();
      expect(link.sent.map((request) => request.requestId)).toEqual(["req-1"]);
      expect(entry("t1")?.phase).toBe("thinking");
    });

    it("une reprise sans levée de la pause ne lance rien", async () => {
      delegation.request(brief("t1"));
      delegation.resume();
      await flush();
      expect(link.sent).toEqual([]);
      expect(entry("t1")).toMatchObject({ phase: "queued", paused: true });
    });
  });
});
