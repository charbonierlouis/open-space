import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import {
  SEARCH_THRESHOLD,
  agentChoices,
  agentLabel,
  assignPrompt,
  filterAgentChoices,
  firstChoice,
  moveChoice,
} from "./task-assign-view";

const rose = agentFixture({
  id: "rose",
  name: "Rose",
  officeId: "a",
  appearance: { color: "#e76f51" },
});
const camille = agentFixture({ id: "camille", name: "Camille", officeId: "a" });
const quentin = agentFixture({ id: "quentin", name: "Quentin", officeId: "a" });
const basile = agentFixture({ id: "basile", name: "Basile", officeId: "b" });
const idea = taskFixture({
  id: "idea",
  title: "Tarifs",
  status: "backlog",
  agentId: null,
  officeId: "a",
});
const accueil = taskFixture({
  id: "acc",
  title: "Page d'accueil",
  status: "in_progress",
  agentId: "camille",
  officeId: "a",
});
const paniers = taskFixture({
  id: "pan",
  title: "Tests du panier",
  status: "in_progress",
  agentId: "quentin",
  officeId: "a",
});

const choices = (
  tasks = [idea, accueil, paniers],
  permissions = [{ agentId: "quentin", taskId: "pan" }],
) => agentChoices({ task: idea, agents: [rose, camille, quentin, basile], tasks, permissions });

describe("agentChoices : les agents du bureau de la tâche, libres ou occupés", () => {
  it("ne propose que les agents du bureau de la tâche, dans l'ordre", () => {
    expect(choices().map((choice) => choice.agentId)).toEqual(["rose", "camille", "quentin"]);
  });

  it("agent sans tâche : « Libre · peut commencer tout de suite »", () => {
    expect(choices()[0]).toMatchObject({
      agentId: "rose",
      name: "Rose",
      initial: "R",
      color: "#e76f51",
      busy: false,
      detail: "Libre · peut commencer tout de suite",
    });
  });

  it("agent qui attend une réponse (#327) : libre pour une autre tâche", () => {
    const pendingQuestion = { text: "Quoi ?", askedAt: 1, attemptId: "x" };
    expect(choices([idea, { ...accueil, pendingQuestion }])[1]).toMatchObject({ busy: false });
  });

  it("agent qui travaille : « Occupé(e) · commencera après « … » »", () => {
    expect(choices()[1]).toMatchObject({
      busy: true,
      detail: "Occupé(e) · commencera après « Page d'accueil »",
    });
  });

  it("agent dont la tâche attend un accord : « Occupé(e) · attend votre accord »", () => {
    expect(choices()[2]).toMatchObject({
      busy: true,
      detail: "Occupé(e) · attend votre accord",
    });
  });

  it("un agent qui a seulement des tâches À faire est occupé : il commencera après la première", () => {
    const queued = taskFixture({
      id: "q",
      title: "Mentions",
      status: "todo",
      agentId: "rose",
      officeId: "a",
      createdAt: 3,
    });
    expect(choices([idea, queued], [])[0]).toMatchObject({
      busy: true,
      detail: "Occupé(e) · commencera après « Mentions »",
    });
  });

  it("changer l'agent d'une tâche À faire : sa propre carte ne rend pas son agent occupé", () => {
    const own = taskFixture({
      id: "own",
      title: "Moi",
      status: "todo",
      agentId: "rose",
      officeId: "a",
    });
    const result = agentChoices({ task: own, agents: [rose], tasks: [own], permissions: [] });
    expect(result[0]).toMatchObject({ busy: false, current: true });
  });

  it("les tâches terminées ou à valider ne rendent pas l'agent occupé", () => {
    const review = taskFixture({ id: "r", status: "review", agentId: "rose", officeId: "a" });
    const done = taskFixture({ id: "d", status: "done", agentId: "rose", officeId: "a" });
    expect(choices([idea, review, done], [])[0]?.busy).toBe(false);
  });
});

describe("assignPrompt : titre du choix", () => {
  it("« À qui la confier ? » et le bureau", () => {
    expect(assignPrompt(officeFixture({ id: "a", name: "Studio Web" }), 3)).toEqual({
      title: "À qui la confier ?",
      subtitle: "Agents du Studio Web",
      empty: null,
    });
  });

  it("bureau sans agent : explication au lieu de la liste", () => {
    expect(assignPrompt(officeFixture({ id: "a", name: "Studio Web" }), 0).empty).toBe(
      "Aucun agent dans ce bureau : embauchez-en un depuis la Boutique.",
    );
  });
});

describe("navigation au clavier dans le choix de l'agent", () => {
  it("le premier choix est le premier agent libre, sinon le premier", () => {
    expect(firstChoice(choices())).toBe(0);
    const allBusy = choices().filter((choice) => choice.busy);
    expect(firstChoice(allBusy)).toBe(0);
    expect(firstChoice([...allBusy, { ...choices()[0]! }])).toBe(2);
    expect(firstChoice([])).toBeNull();
  });

  it("flèches bas / haut avec retour au début ou à la fin", () => {
    expect(moveChoice({ index: 0, count: 3, key: "ArrowDown" })).toBe(1);
    expect(moveChoice({ index: 2, count: 3, key: "ArrowDown" })).toBe(0);
    expect(moveChoice({ index: 0, count: 3, key: "ArrowUp" })).toBe(2);
    expect(moveChoice({ index: 1, count: 3, key: "ArrowRight" })).toBe(2);
    expect(moveChoice({ index: 1, count: 3, key: "ArrowLeft" })).toBe(0);
  });

  it("Début et Fin", () => {
    expect(moveChoice({ index: 1, count: 3, key: "Home" })).toBe(0);
    expect(moveChoice({ index: 1, count: 3, key: "End" })).toBe(2);
  });

  it("autres touches ou liste vide : aucun mouvement", () => {
    expect(moveChoice({ index: 1, count: 3, key: "a" })).toBeNull();
    expect(moveChoice({ index: 0, count: 0, key: "ArrowDown" })).toBeNull();
  });
});

describe("rôle de l'agent dans les choix", () => {
  it("remonte le rôle de chaque agent, sans espaces autour", () => {
    const [first] = agentChoices({
      task: idea,
      agents: [agentFixture({ id: "z", name: "Zoé", officeId: "a", role: "  Développeuse " })],
      tasks: [idea],
      permissions: [],
    });
    expect(first?.role).toBe("Développeuse");
  });

  it("garde un agent occupé dans la liste, avec son rôle", () => {
    expect(choices()[1]).toMatchObject({ name: "Camille", role: "Développeuse", busy: true });
  });
});

describe("agentLabel : « Nom · Rôle · Bureau »", () => {
  it("assemble le nom, le rôle et le bureau", () => {
    expect(agentLabel({ name: "Léa", role: "Rédactrice" })).toBe("Léa · Rédactrice");
    expect(agentLabel({ name: "Léa", role: "Rédactrice" }, { office: "Studio" })).toBe(
      "Léa · Rédactrice · Studio",
    );
  });

  it("omet un rôle vide, sans séparateur orphelin ni « undefined »", () => {
    expect(agentLabel({ name: "Léa", role: "  " })).toBe("Léa");
    expect(agentLabel({ name: "Léa", role: "" }, { office: "Studio" })).toBe("Léa · Studio");
  });
});

describe("filterAgentChoices : nom ou rôle, sans accents ni majuscules", () => {
  const list = [
    { name: "Léa", role: "Développeuse" },
    { name: "Devon", role: "Comptable" },
    { name: "Sam", role: "Designer" },
    { name: "Noé", role: "" },
  ];

  it("trouve par le rôle, accents ignorés", () => {
    expect(filterAgentChoices(list, "developp").map((c) => c.name)).toEqual(["Léa"]);
  });

  it("trouve par le nom ou le rôle : « dev »", () => {
    expect(filterAgentChoices(list, "DEV").map((c) => c.name)).toEqual(["Léa", "Devon"]);
  });

  it("une recherche vide garde tout le monde, dans l'ordre", () => {
    expect(filterAgentChoices(list, "  ")).toEqual(list);
  });

  it("aucune correspondance : liste vide", () => {
    expect(filterAgentChoices(list, "zzz")).toEqual([]);
  });

  it("le champ de recherche apparaît à partir de 8 agents", () => {
    expect(SEARCH_THRESHOLD).toBe(8);
  });
});
