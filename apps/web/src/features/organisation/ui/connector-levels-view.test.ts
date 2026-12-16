import { describe, expect, it } from "vitest";
import { agentFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { toolPolicyForLevels } from "../domain/tool-policy";
import {
  connectorChoiceOptions,
  connectorLevelsToSave,
  connectorRows,
  connectorScopeOf,
  isConnectorsDirty,
  permissionChange,
  rebaseConnectorLevels,
  withConnectorChoice,
} from "./connector-levels-view";

const atlassian = toolFixture({ id: "atlassian", name: "Atlassian" });
const docs = toolFixture({ id: "docs", name: "Documentation" });
const plugin = toolFixture({ id: "mon-plugin", kind: "plugin", name: "Plugin", path: "/a/b" });
const browser = toolFixture({ id: "browser", kind: "browser", name: "Navigateur" });
const connectors = [atlassian, docs];

describe("connector-levels-view : une ligne par connecteur de l'entreprise (#207)", () => {
  it("propose le défaut « Automatique pour la lecture seule », puis Jamais / Vous demande avant / Automatique", () => {
    expect(connectorChoiceOptions().map((o) => [o.value, o.label])).toEqual([
      ["default", "Automatique pour la lecture seule"],
      ["never", "Jamais"],
      ["ask", "Vous demande avant"],
      ["auto", "Automatique"],
    ]);
  });

  it("une ligne par connecteur (ni plugin ni navigateur), le défaut sans réglage", () => {
    const rows = connectorRows([atlassian, plugin, browser, docs], { docs: "ask" });
    expect(rows.map((r) => [r.id, r.name, r.choice])).toEqual([
      ["atlassian", "Atlassian", "default"],
      ["docs", "Documentation", "ask"],
    ]);
  });

  it("aucun connecteur : aucune ligne", () => {
    expect(connectorRows([plugin, browser], {})).toEqual([]);
  });

  it("withConnectorChoice règle un connecteur et retire la clé pour le défaut", () => {
    expect(withConnectorChoice({}, "docs", "auto")).toEqual({ docs: "auto" });
    expect(withConnectorChoice({ docs: "auto", atlassian: "never" }, "docs", "default")).toEqual({
      atlassian: "never",
    });
  });

  it("isConnectorsDirty : faux tant que le brouillon égale les niveaux enregistrés", () => {
    expect(isConnectorsDirty(undefined, {}, connectors)).toBe(false);
    expect(isConnectorsDirty({ docs: "ask" }, { docs: "ask" }, connectors)).toBe(false);
    expect(isConnectorsDirty({ docs: "ask" }, {}, connectors)).toBe(true);
    expect(isConnectorsDirty(undefined, { docs: "auto" }, connectors)).toBe(true);
  });

  it("isConnectorsDirty ignore un niveau enregistré d'un connecteur disparu", () => {
    expect(isConnectorsDirty({ ancien: "never" }, {}, connectors)).toBe(false);
  });

  it("connectorLevelsToSave ne garde que les connecteurs de l'entreprise", () => {
    expect(
      connectorLevelsToSave({ docs: "auto", ancien: "never", "mon-plugin": "ask" }, [
        ...connectors,
        plugin,
      ]),
    ).toEqual({ docs: "auto" });
  });

  it("connectorLevelsToSave conserve tel quel le niveau d'un connecteur de l'entreprise qui n'est plus disponible pour l'agent", () => {
    expect(
      connectorLevelsToSave({ docs: "auto", atlassian: "never" }, [docs], ["atlassian"]),
    ).toEqual({ docs: "auto", atlassian: "never" });
  });

  it("connectorScopeOf : les connecteurs disponibles pour l'agent, et ceux de l'entreprise qui ne le sont pas", () => {
    const office = { name: "Bureau", toolAccess: { mode: "explicit", toolIds: ["docs"] } } as const;
    const scope = connectorScopeOf([atlassian, docs, plugin, browser], office, {
      kind: "hired",
      toolAccess: { mode: "inherit" },
    });
    expect(scope.available.map((tool) => tool.id)).toEqual(["docs"]);
    expect(scope.retainedIds).toEqual(["atlassian"]);
  });

  it("connectorScopeOf : sans bureau, tout est disponible ; le CEO n'a rien", () => {
    const all = connectorScopeOf([atlassian, docs], null, {
      kind: "hired",
      toolAccess: { mode: "inherit" },
    });
    expect(all.available.map((tool) => tool.id)).toEqual(["atlassian", "docs"]);
    expect(all.retainedIds).toEqual([]);
    expect(
      connectorScopeOf([atlassian], null, { kind: "ceo", toolAccess: { mode: "inherit" } })
        .available,
    ).toEqual([]);
  });

  it("rebase : un connecteur non touché prend la valeur relue, un connecteur touché garde la saisie", () => {
    expect(
      rebaseConnectorLevels(
        { docs: "ask" },
        { docs: "ask", atlassian: "never" },
        { docs: "auto", atlassian: "ask" },
        connectors,
      ),
    ).toEqual({ docs: "auto", atlassian: "never" });
  });
});

describe("permissionChange : ce que « Enregistrer » envoie (#207)", () => {
  const restricted = agentFixture({
    ...toolPolicyForLevels({ read: "auto", edit: "ask", web: "never", commands: "ask" }),
  });
  const unrestricted = agentFixture({});
  const saved = { read: "auto", edit: "ask", web: "never", commands: "ask" } as const;

  it("rien à enregistrer tant que rien n'a changé", () => {
    expect(permissionChange(restricted, saved, {}, connectors)).toBeNull();
    expect(permissionChange(unrestricted, saved, {}, connectors)).toBeNull();
  });

  it("agent restreint, capacités seules : pas de connectorLevels", () => {
    expect(permissionChange(restricted, { ...saved, edit: "auto" }, {}, connectors)).toEqual({
      levels: { ...saved, edit: "auto" },
    });
  });

  it("agent non restreint : seulement les connecteurs, jamais de capacités", () => {
    expect(
      permissionChange(unrestricted, { ...saved, edit: "auto" }, { docs: "auto" }, connectors),
    ).toEqual({ connectorLevels: { docs: "auto" } });
  });

  it("agent restreint : capacités et connecteurs ensemble", () => {
    expect(
      permissionChange(restricted, { ...saved, edit: "auto" }, { docs: "never" }, connectors),
    ).toEqual({ levels: { ...saved, edit: "auto" }, connectorLevels: { docs: "never" } });
  });

  it("un connecteur réglé mais non disponible pour l'agent reste dans ce qui est envoyé", () => {
    const withHidden = agentFixture({ connectorLevels: { atlassian: "never" } });
    expect(
      permissionChange(
        withHidden,
        saved,
        { atlassian: "never", docs: "auto" },
        [docs],
        ["atlassian"],
      ),
    ).toEqual({ connectorLevels: { atlassian: "never", docs: "auto" } });
  });

  it("repasser un connecteur au défaut envoie `{}` (efface)", () => {
    const withLevel = agentFixture({ connectorLevels: { docs: "auto" } });
    expect(permissionChange(withLevel, saved, {}, connectors)).toEqual({ connectorLevels: {} });
  });
});
