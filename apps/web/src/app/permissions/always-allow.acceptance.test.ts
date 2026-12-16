import { describe, expect, it, vi } from "vitest";
import { AlwaysAllowFromBrowser } from "@/features/organisation/application/always-allow-from-browser";
import { ChangeAgentModelFromBrowser } from "@/features/organisation/application/change-agent-model-from-browser";
import { ChangeOfficeFromBrowser } from "@/features/organisation/application/change-office-from-browser";
import { CloseOfficeFromBrowser } from "@/features/organisation/application/close-office-from-browser";
import { DismissAgentFromBrowser } from "@/features/organisation/application/dismiss-agent-from-browser";
import { HireFromCatalogue } from "@/features/organisation/application/hire-from-catalogue";
import { LoadOrganisation } from "@/features/organisation/application/load-organisation";
import { OpenOfficeFromBrowser } from "@/features/organisation/application/open-office-from-browser";
import { OrganisationSession } from "@/features/organisation/application/organisation-session";
import { RestrictAgentFromBrowser } from "@/features/organisation/application/restrict-agent-from-browser";
import { ReviseAgentFromBrowser } from "@/features/organisation/application/revise-agent-from-browser";
import { SetAgentPermissionsFromBrowser } from "@/features/organisation/application/set-agent-permissions-from-browser";
import { TaskCommandsFromBrowser } from "@/features/organisation/application/task-commands-from-browser";
import { toolPolicyForLevels } from "@/features/organisation/domain/tool-policy";
import { CAPABILITY_LABELS } from "@/features/organisation/ui/capability-labels";
import { connectorRows } from "@/features/organisation/ui/connector-levels-view";
import { alwaysAllowAndAnswer } from "@/features/agent-sessions/ui/always-allow-flow";
import { alwaysAllowOffer } from "@/features/agent-sessions/ui/always-allow-view";
import { FakeOrganisationApi } from "../../testing/fake-organisation-api";
import { agentFixture, officeFixture, toolFixture } from "../../testing/organisation-fixtures";
import { alwaysAllowAdapter, grantAgentOf } from "./always-allow-composition";

// Acceptation de « Toujours autoriser » (#207) : la vraie session, le vrai cas d'usage et la vraie
// vue sur un faux serveur ; ce que la fenêtre de demande ferait, sans React.

const TOOLS = [toolFixture({ id: "atlassian", name: "Atlassian" })];

function setup() {
  const api = new FakeOrganisationApi({
    offices: [officeFixture({ id: "o" })],
    agents: [
      agentFixture({ id: "ada", name: "Ada", officeId: "o" }),
      agentFixture({
        id: "bob",
        name: "Bob",
        officeId: "o",
        ...toolPolicyForLevels({ read: "auto", edit: "ask", web: "ask", commands: "ask" }),
      }),
      agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "o" }),
    ],
  });
  const session = new OrganisationSession(
    new LoadOrganisation(api),
    new OpenOfficeFromBrowser(api),
    new ChangeOfficeFromBrowser(api),
    new CloseOfficeFromBrowser(api),
    new HireFromCatalogue(api),
    new ReviseAgentFromBrowser(api),
    new DismissAgentFromBrowser(api),
    new TaskCommandsFromBrowser(api),
    new ChangeAgentModelFromBrowser(api),
    new RestrictAgentFromBrowser(api),
    new SetAgentPermissionsFromBrowser(api),
    new AlwaysAllowFromBrowser(api),
  );
  const find = (id: string) =>
    session.getState().agentsByOffice["o"]?.find((agent) => agent.id === id)!;
  const press = async (agentId: string, tool: string, input: unknown = {}) => {
    const offer = alwaysAllowOffer({
      tool,
      input,
      agent: grantAgentOf(find(agentId)),
      companyTools: TOOLS,
      capabilityLabels: CAPABILITY_LABELS,
    });
    if (!offer) return { offer: null, outcome: null, answer: vi.fn() };
    const answer = vi.fn(() => true);
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId,
      tool,
      alwaysAllow: alwaysAllowAdapter(session, find(agentId).name),
      answer,
    });
    return { offer, outcome, answer };
  };
  return { api, session, find, press };
}

describe("« Toujours autoriser » : de la demande à la fiche (#207)", () => {
  it("mcp__atlassian__getJiraIssue : alwaysAllow appelé, demande autorisée, la fiche affiche Automatique", async () => {
    const { api, session, find, press } = setup();
    await session.load();
    const { outcome, answer } = await press("ada", "mcp__atlassian__getJiraIssue");
    expect(api.alwaysAllowCalls).toEqual([{ id: "ada", tool: "mcp__atlassian__getJiraIssue" }]);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({
      status: "done",
      announcement: "Connecteur Atlassian réglé sur Automatique",
    });
    const rows = connectorRows(TOOLS, find("ada").connectorLevels ?? {});
    expect(rows.map((row) => [row.name, row.choice])).toEqual([["Atlassian", "auto"]]);
  });

  it("Bash avec Commandes = Demander : capacité Automatique, demande autorisée", async () => {
    const { session, find, press } = setup();
    await session.load();
    const { outcome, answer } = await press("bob", "Bash", { command: "pnpm test" });
    expect(outcome?.status).toBe("done");
    expect(outcome?.announcement).toBe("Lancer des commandes réglé sur Automatique");
    expect(answer).toHaveBeenCalledTimes(1);
    expect(find("bob").allowedTools).toContain("Bash");
  });

  it("absent pour WebFetch / WebSearch, le CEO verrouillé et un fichier auto-exécuté", async () => {
    const { session, press } = setup();
    await session.load();
    expect((await press("bob", "WebFetch", { url: "https://a.fr" })).offer).toBeNull();
    expect((await press("bob", "WebSearch", { query: "x" })).offer).toBeNull();
    expect((await press("ceo", "Bash")).offer).toBeNull();
    expect((await press("ceo", "mcp__atlassian__x")).offer).toBeNull();
    expect((await press("bob", "Write", { file_path: ".vscode/tasks.json" })).offer).toBeNull();
  });

  it("refus du serveur : la demande reste ouverte et l'erreur est annoncée", async () => {
    const { api, session, press } = setup();
    await session.load();
    api.alwaysAllowFailure = { kind: "rejected", code: "ceo_locked", message: "Verrouillé." };
    const { outcome, answer } = await press("bob", "Bash");
    expect(answer).not.toHaveBeenCalled();
    expect(outcome?.status).toBe("failed");
    expect(outcome?.announcement).toMatch(/CEO/);
    expect(outcome?.announcement).toMatch(/La demande reste ouverte/);
  });

  it("grantAgentOf : restreint ou non, CEO, niveaux des capacités", async () => {
    const { session, find } = setup();
    await session.load();
    expect(grantAgentOf(find("ada"))).toMatchObject({
      name: "Ada",
      isCeo: false,
      restricted: false,
    });
    expect(grantAgentOf(find("bob"))).toMatchObject({
      isCeo: false,
      restricted: true,
      capabilityLevels: { read: "auto", edit: "ask", web: "ask", commands: "ask" },
    });
    expect(grantAgentOf(find("ceo")).isCeo).toBe(true);
  });
});
