import { describe, expect, it } from "vitest";
import {
  officeFixture,
  taskFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ClaimTasksForDispatch } from "../application/claim-tasks-for-dispatch";
import { HireProfile } from "../application/hire-profile";
import { UpdateAgent } from "../application/update-agent";
import { BridgeTaskExecutionLink, type ChannelMessage } from "./bridge-task-execution-link";

/**
 * Acceptation (#271), chemin réel : recrutement, renommage, réservation par le cas d'usage, puis
 * message `task.assign` posté vers le bridge, pour une tâche simple et pour une étape de workflow.
 */
const PATHS = ["tâche simple", "étape de workflow"] as const;

async function launchedPrompt(path: (typeof PATHS)[number], names: readonly string[]) {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture({ workingDirectory: "open-space" })] });
  const hired = await new HireProfile(...world.deps).execute({
    profileId: "backend-developer",
    officeId: "office-1",
  });
  if (!hired.ok) throw new Error(hired.error.message);
  const agentId = hired.value.id;
  for (const name of names) {
    const renamed = await new UpdateAgent(...world.deps).execute(agentId, { name });
    if (!renamed.ok) throw new Error(renamed.error.message);
  }
  if (path === "tâche simple") {
    await world.put({ tasks: [taskFixture({ agentId })] });
  } else {
    const steps = workflowFixture().steps.map((step) => ({ ...step, agentId }));
    await world.put({
      workflows: [workflowFixture({ steps })],
      tasks: [taskFixture({ agentId, status: "in_progress" })],
      workflowRuns: [workflowRunFixture({ steps })],
    });
  }
  const claimed = await new ClaimTasksForDispatch(...world.deps).execute(5);
  if (!claimed.ok) throw new Error(claimed.error.message);
  expect(claimed.value).toHaveLength(1);
  const assignment = claimed.value[0]!;
  expect(assignment.stepKind !== undefined).toBe(path === "étape de workflow");

  const posted: ChannelMessage[] = [];
  new BridgeTaskExecutionLink({
    subscribe: () => () => {},
    post: (message) => posted.push(message) > 0,
  }).launch(assignment);
  const sent = posted[0] as unknown as { type: string; agent: { systemPrompt: string } };
  expect(sent.type).toBe("task.assign");
  const stored = world.uow.snapshot().agents[0]!.systemPrompt;
  expect(stored.startsWith("Tu es {{nom}}, ")).toBe(true);
  return sent.agent.systemPrompt;
}

describe.each(PATHS)("task.assign d'un agent renommé (#271) : %s", (path) => {
  it("dit « Tu es Max » après un renommage", async () => {
    const prompt = await launchedPrompt(path, ["Max"]);
    expect(prompt.startsWith("Tu es Max, ")).toBe(true);
    expect(prompt).not.toContain("Basile");
    expect(prompt).not.toContain("{{nom}}");
  });

  it("ne porte que le dernier nom après deux renommages", async () => {
    const prompt = await launchedPrompt(path, ["Max", "Zoé"]);
    expect(prompt.startsWith("Tu es Zoé, ")).toBe(true);
    expect(prompt).not.toMatch(/Max|Basile/);
  });

  it.each(["$&$1$$", "{{nom}}", "{{"])("insère littéralement le nom %s", async (name) => {
    const prompt = await launchedPrompt(path, [name]);
    expect(prompt.startsWith(`Tu es ${name}, `)).toBe(true);
  });
});
