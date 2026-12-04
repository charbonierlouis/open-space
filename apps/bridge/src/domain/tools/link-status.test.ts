import { describe, expect, it } from "vitest";
import {
  linkStatusOf,
  partitionByLink,
  runtimeStatusOf,
  toolLinkReport,
  type ToolLinkReport,
} from "./link-status";

describe("linkStatusOf", () => {
  it("linked pour l'empreinte exacte, changed si une autre est autorisée pour le même id, sinon unlinked", () => {
    expect(linkStatusOf("abc", "abc")).toBe("linked");
    expect(linkStatusOf("abc", "def")).toBe("changed");
    expect(linkStatusOf(undefined, "def")).toBe("unlinked");
  });
});

describe("runtimeStatusOf (statuts du SDK après démarrage)", () => {
  it("failed → unreachable", () => {
    expect(runtimeStatusOf("failed", true)).toBe("unreachable");
    expect(runtimeStatusOf("failed", false)).toBe("unreachable");
  });

  it("needs-auth → expired avec identifiant, sinon unlinked", () => {
    expect(runtimeStatusOf("needs-auth", true)).toBe("expired");
    expect(runtimeStatusOf("needs-auth", false)).toBe("unlinked");
  });

  it("connected → linked ; pending et disabled → rien à signaler", () => {
    expect(runtimeStatusOf("connected", false)).toBe("linked");
    expect(runtimeStatusOf("pending", true)).toBeUndefined();
    expect(runtimeStatusOf("disabled", true)).toBeUndefined();
  });
});

describe("toolLinkReport", () => {
  it("omet un message absent et neutralise puis coupe un message long", () => {
    expect(toolLinkReport("a", "linked")).toEqual({ toolId: "a", status: "linked" });
    const report = toolLinkReport("a", "invalid", `x\u001b[31m${"y".repeat(300)}`);
    expect(report.message).not.toContain("\u001b");
    expect(report.message).toContain("[U+001B]");
    expect(report.message?.length).toBeLessThanOrEqual(200);
  });
});

describe("partitionByLink", () => {
  it("ne charge que les outils reliés et liste les autres avec leur raison", () => {
    const reports: ToolLinkReport[] = [
      { toolId: "a", status: "linked" },
      { toolId: "b", status: "changed" },
      { toolId: "c", status: "unsupported" },
      { toolId: "d", status: "linked" },
    ];
    const items = reports.map((report) => ({ report }));
    const { loaded, unavailable } = partitionByLink(items);
    expect(loaded.map((i) => i.report.toolId)).toEqual(["a", "d"]);
    expect(unavailable).toEqual([reports[1], reports[2]]);
  });
});
