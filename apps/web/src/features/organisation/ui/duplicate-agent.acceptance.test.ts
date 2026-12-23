import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
} from "../../../testing/organisation-fixtures";
import { createTestSession } from "../../../testing/organisation-session";
import { renderAgentPrompt } from "../domain/agent-prompt";
import { isAgentNameTaken, reservedAgentNames } from "../domain/agent-name-proposal";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import {
  duplicationColor,
  duplicationOffers,
  duplicationTools,
  proposedName,
} from "./duplicate-step-view";
import { hiredProfileIds, shopCards } from "./shop-view";

// Parcours d'acceptation de la duplication (#444) sur la fausse API : ce que l'étape calcule, puis ce
// que la session crée.

const source = agentFixture({
  id: "src",
  officeId: "a",
  name: "Rose",
  profileId: "reviewer",
  systemPrompt: "Tu es {{nom}}, tu relis.",
  requestableTools: ["Bash"],
  toolApproval: "ask_always",
  skillLevels: { deploy: "auto" },
  model: "opus",
  toolAccess: { mode: "explicit", toolIds: ["docs", "web"] },
});

const setup = async () => {
  const api = new FakeOrganisationApi({
    offices: [
      officeFixture({ id: "a", name: "A" }),
      officeFixture({
        id: "b",
        name: "B",
        slot: { x: 1, y: 0 },
        toolAccess: { mode: "explicit", toolIds: ["web"] },
      }),
    ],
    agents: [structuredClone(source)],
    tasks: [taskFixture({ officeId: "a", agentId: "src" })],
  });
  api.companyToolIds = ["docs", "web"];
  const session = createTestSession(api);
  await session.load();
  return { api, session };
};

const stateAgents = (session: Awaited<ReturnType<typeof setup>>["session"]) =>
  Object.values(session.getState().agentsByOffice).flat();

describe("parcours « Dupliquer » (#444)", () => {
  it("crée un seul agent dans le bureau choisi, sans carte de plus ni changement de la source", async () => {
    const { api, session } = await setup();
    const agents = stateAgents(session);
    const cardsBefore = shopCards(RECRUITMENT_CATALOGUE, hiredProfileIds(agents)).length;

    // Ouverture de l'étape.
    const offer = duplicationOffers(agents).get("reviewer")!;
    const name = proposedName({ agents, profiles: [], draw: 0.3 })!;
    const color = duplicationColor(source, agents);
    const [, office] = session.getState().offices;
    const tools = duplicationTools({
      companyTools: [toolFixture({ id: "docs" }), toolFixture({ id: "web" })],
      source,
      sourceOffice: session.getState().offices[0]!,
      targetOffice: office!,
      override: null,
      copyName: name,
    });
    expect(offer.blockedReason).toBeNull();
    expect(isAgentNameTaken(name, reservedAgentNames(agents, []))).toBe(false);
    expect(color).not.toBe(source.appearance.color);
    // Annuler à ce stade : rien n'a été demandé au serveur.
    expect(api.duplicated).toEqual([]);

    // Validation.
    const result = await session.duplicateAgent(offer.sourceId, {
      officeId: office!.id,
      name,
      color,
    });
    if (!result.ok) throw new Error("la duplication a échoué");
    const copy = result.value;

    expect(api.agents).toHaveLength(2);
    expect(copy).toMatchObject({
      name,
      officeId: "b",
      appearance: { color },
      role: source.role,
      systemPrompt: source.systemPrompt,
      requestableTools: ["Bash"],
      skillLevels: { deploy: "auto" },
      model: "opus",
      profileId: null,
      toolAccess: tools.access,
    });
    expect(renderAgentPrompt(copy)).toBe(`Tu es ${name}, tu relis.`);
    expect(api.agents[0]).toEqual(source);
    expect(api.tasks.filter((task) => task.agentId === copy.id)).toEqual([]);
    const after = stateAgents(session);
    expect(shopCards(RECRUITMENT_CATALOGUE, hiredProfileIds(after))).toHaveLength(cardsBefore);
    expect([...duplicationOffers(after).keys()]).toEqual(["reviewer"]);
  });
});
