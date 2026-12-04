import { describe, expect, it } from "vitest";
import { EMPTY_TOOL_LINK_STATE, applyToolLinkNotice, toolsToCheck } from "./tool-link-state";
import { toolFixture } from "../../../testing/organisation-fixtures";

const linked = { toolId: "docs", status: "linked" } as const;

describe("applyToolLinkNotice : état des liaisons connu du navigateur", () => {
  it("tool.status : met à jour un outil", () => {
    const state = applyToolLinkNotice(EMPTY_TOOL_LINK_STATE, { type: "status", report: linked });
    expect(state.reports).toEqual({ docs: linked });
  });

  it("tool.status : remplace l'état précédent du même outil, garde les autres", () => {
    let state = applyToolLinkNotice(EMPTY_TOOL_LINK_STATE, {
      type: "checked",
      reports: [linked, { toolId: "slack", status: "unlinked" }],
    });
    state = applyToolLinkNotice(state, {
      type: "status",
      report: { toolId: "docs", status: "expired" },
    });
    expect(state.reports).toEqual({
      docs: { toolId: "docs", status: "expired" },
      slack: { toolId: "slack", status: "unlinked" },
    });
  });

  it("tools.checked : reprend chaque état", () => {
    const state = applyToolLinkNotice(EMPTY_TOOL_LINK_STATE, {
      type: "checked",
      reports: [linked],
    });
    expect(state.reports.docs).toEqual(linked);
  });

  it("outils indisponibles d'une tâche : retenus par tâche, et leur état est aussi connu", () => {
    const reports = [{ toolId: "slack", status: "unlinked" }] as const;
    const state = applyToolLinkNotice(EMPTY_TOOL_LINK_STATE, {
      type: "unavailable",
      taskId: "t1",
      reports,
    });
    expect(state.unavailable).toEqual({ t1: reports });
    expect(state.reports.slack).toEqual(reports[0]);
  });

  it("perte de la liaison : les états ne sont plus fiables, le constat sur les tâches reste", () => {
    let state = applyToolLinkNotice(EMPTY_TOOL_LINK_STATE, {
      type: "unavailable",
      taskId: "t1",
      reports: [{ toolId: "slack", status: "unlinked" }],
    });
    state = applyToolLinkNotice(state, { type: "status", report: linked });
    state = applyToolLinkNotice(state, { type: "unlinked" });
    expect(state.reports).toEqual({});
    expect(Object.keys(state.unavailable)).toEqual(["t1"]);
  });

  it("ne retient qu'un nombre borné de tâches (les plus récentes)", () => {
    let state = EMPTY_TOOL_LINK_STATE;
    for (let i = 0; i < 300; i += 1) {
      state = applyToolLinkNotice(state, {
        type: "unavailable",
        taskId: `t${i}`,
        reports: [{ toolId: "slack", status: "unlinked" }],
      });
    }
    expect(Object.keys(state.unavailable).length).toBeLessThanOrEqual(200);
    expect(state.unavailable.t299).toBeDefined();
    expect(state.unavailable.t0).toBeUndefined();
  });
});

describe("toolsToCheck : outils dont l'état se demande au bridge", () => {
  it("les connecteurs et plugins, pas le navigateur (pas encore pris en charge)", () => {
    const tools = [
      toolFixture(),
      { id: "p", kind: "plugin", name: "P", path: "p" } as const,
      { id: "browser", kind: "browser", name: "Navigateur" } as const,
    ];
    expect(toolsToCheck(tools).map((t) => t.id)).toEqual(["docs", "p"]);
  });
});
