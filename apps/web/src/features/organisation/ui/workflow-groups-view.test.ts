import { describe, expect, it } from "vitest";
import {
  agentFixture,
  agentGroupFixture,
  runHistoryFixture,
  workflowFixture,
  workflowRunViewFixture,
} from "../../../testing/organisation-fixtures";
import type { WorkflowStep } from "../domain/workflow";
import { workflowOptions } from "./routine-workflow-options";
import {
  agentProblem,
  editorFromWorkflow,
  groupOptions,
  holderValue,
  setHolder,
  validateEditor,
} from "./workflow-editor-view";
import { groupCheckOf, launchProblem } from "./workflow-agents";
import { launchChoices, launchRecap } from "./workflow-launch-view";
import { runCardLine, runHistory } from "./workflow-run-view";
import { workflowSections } from "./workflows-view";

const ada = agentFixture({ id: "agent-1", name: "Ada" });
const lea = agentFixture({ id: "lea", name: "Léa" });
const agents = [ada, lea];
const devs = agentGroupFixture({ id: "devs", name: "Développeurs", memberIds: ["agent-1", "lea"] });
const empty = agentGroupFixture({ id: "qa", name: "Testeurs", memberIds: [] });
const groups = [devs, empty];
const isAgent = (id: string) => agents.some((agent) => agent.id === id);

/** La fixture, dont l'étape « Relire » est confiée à ce groupe. */
const heldBy = (groupId: string) =>
  workflowFixture({
    id: "wf",
    steps: workflowFixture().steps.map((step): WorkflowStep =>
      step.id === "review" ? { ...step, agentId: null, groupId } : step,
    ),
  });

describe("éditeur : confier une étape à un groupe (#418)", () => {
  const form = editorFromWorkflow(heldBy("devs"));

  it("propose les groupes avec leur effectif et leur bureau ; un groupe vide le dit", () => {
    expect(groupOptions(groups, [{ id: "office-1", name: "Produit" }])).toEqual([
      { value: "group:devs", label: "Groupe Développeurs · 2 membres · Produit", disabled: false },
      {
        value: "group:qa",
        label: "Groupe Testeurs · aucun membre (à compléter avant de lancer) · Produit",
        disabled: false,
      },
    ]);
  });

  it("choisir un groupe retire l'agent, et inversement", () => {
    expect(holderValue(form.steps[1]!)).toBe("group:devs");
    const toAgent = setHolder(form, 1, "lea");
    expect(toAgent.steps[1]).toMatchObject({ agentId: "lea", groupId: null });
    expect(holderValue(toAgent.steps[1]!)).toBe("lea");
    const toGroup = setHolder(toAgent, 0, "group:qa");
    expect(toGroup.steps[0]).toMatchObject({ agentId: null, groupId: "qa" });
    expect(validateEditor(toGroup, isAgent, groupCheckOf(groups)).error).toBeNull();
  });

  it("groupe supprimé : l'étape est à réparer et l'enregistrement attend", () => {
    const step = form.steps[1]!;
    expect(agentProblem(step, isAgent, groupCheckOf(groups))).toBeNull();
    expect(agentProblem(step, isAgent, groupCheckOf([]))).toBe(
      "Groupe supprimé : choisissez-en un autre",
    );
    expect(validateEditor(form, isAgent, groupCheckOf([])).error).toMatchObject({
      scope: "step",
      index: 1,
      field: "agentId",
    });
  });

  it("sans destinataire : l'étape le demande", () => {
    const step = { ...form.steps[1]!, groupId: null };
    expect(agentProblem(step, isAgent)).toBe("Choisissez un destinataire pour cette étape");
  });
});

describe("lancer un workflow avec un groupe (#418)", () => {
  it("groupe supprimé : à réparer ; vide : la raison le nomme ; groupes illisibles : pas de faux refus", () => {
    const problem = (groupId: string, known: typeof groups | null) =>
      launchProblem(heldBy(groupId), isAgent, [], known);
    expect(problem("devs", groups)).toBeNull();
    expect(problem("parti", groups)).toMatchObject({ kind: "repair" });
    expect(problem("qa", groups)).toEqual({
      kind: "empty_group",
      reason: "Groupe « Testeurs » vide : ajoutez-lui un agent pour lancer ce workflow.",
    });
    expect(problem("parti", null)).toBeNull();
  });

  it("choix et récapitulatif nomment le groupe", () => {
    expect(launchChoices([heldBy("devs")], agents, groups)[0]).toMatchObject({ launchable: true });
    expect(launchChoices([heldBy("qa")], agents, groups)[0]).toMatchObject({ launchable: false });
    expect(launchRecap(heldBy("devs"), agents, groups).steps[1]).toMatchObject({
      agent: "Groupe Développeurs",
    });
  });

  it("cartes « Mes workflows » : à réparer seulement si le groupe a disparu", () => {
    const card = (known: typeof groups) =>
      workflowSections([heldBy("devs")], isAgent, [], { tasks: [], agents }, known).mine[0];
    expect(card(groups)).toMatchObject({ needsRepair: false, use: { disabled: false } });
    expect(card([])).toMatchObject({ needsRepair: true, use: { disabled: true } });
  });

  it("routine : aperçu avec le groupe, et la raison quand il est vide ou supprimé", () => {
    const option = (groupId: string) => workflowOptions([heldBy(groupId)], agents, groups)[0]!;
    expect(option("devs")).toMatchObject({ problem: null });
    expect(option("devs").steps[1]).toMatchObject({ agent: "Groupe Développeurs", broken: false });
    expect(option("qa").problem).toMatchObject({ title: "Un groupe du workflow est vide" });
    expect(option("parti").steps[1]).toMatchObject({ agent: "Groupe supprimé", broken: true });
    expect(option("parti").problem?.message).toContain("L'étape 2 « Relire » n'a plus de groupe.");
  });
});

describe("suivi d'une étape de groupe (#418)", () => {
  const run = (override: Parameters<typeof workflowRunViewFixture>[0] = {}) =>
    workflowRunViewFixture({ steps: heldBy("devs").steps, currentStepId: "review", ...override });
  const record = runHistoryFixture({ stepId: "review", agentId: "lea", issue: "running" });

  it("en attente : le groupe ; en cours : l'agent et son groupe", () => {
    const waiting = run({ awaitingDispatch: true });
    expect(runCardLine(waiting, agents, undefined, groups)?.text).toBe(
      "Étape 2 sur 3 : Relire · Groupe Développeurs · attend d'être lancée",
    );
    expect(runHistory(waiting, agents, groups).at(-1)).toMatchObject({
      agent: "Groupe Développeurs",
    });
    const live = run({ history: [record] });
    expect(runCardLine(live, agents, undefined, groups)?.text).toBe(
      "Étape 2 sur 3 : Relire · Léa · Développeurs",
    );
  });

  it("historique : « Léa · Développeurs » ; groupe supprimé depuis : l'agent seul", () => {
    const done = run({ history: [{ ...record, issue: "ok" }], status: "completed" });
    expect(runHistory(done, agents, groups)[0]?.agent).toBe("Léa · Développeurs");
    expect(runHistory(done, agents, [])[0]?.agent).toBe("Léa");
  });

  it("pause sur groupe vide : le motif et le groupe", () => {
    const pauseMessage =
      "Le groupe « Développeurs » est vide. Ajoutez un agent à ce groupe, puis relancez l'étape « Relire ».";
    expect(runCardLine(run({ status: "paused", pauseMessage }), agents, undefined, groups)).toEqual(
      {
        tone: "alert",
        text: `En pause à l'étape 2 sur 3 : Relire (Groupe Développeurs). ${pauseMessage}`,
      },
    );
  });
});
