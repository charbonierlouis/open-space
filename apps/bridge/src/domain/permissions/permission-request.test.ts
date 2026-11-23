import { describe, expect, it } from "vitest";
import {
  DENY_CANCELLED_MESSAGE,
  DENY_DEFAULT_MESSAGE,
  DENY_TIMEOUT_MESSAGE,
  PermissionRequest,
} from "./permission-request";

const newRequest = () =>
  new PermissionRequest({
    requestId: "r1",
    agentId: "a1",
    taskId: "t1",
    toolUseId: "u1",
    tool: "Bash",
    input: { command: "ls" },
    expiresAt: 1000,
  });

describe("PermissionRequest", () => {
  it("est en attente à la création", () => {
    const request = newRequest();
    expect(request.outcome).toBeUndefined();
    expect(request.isResolved).toBe(false);
  });

  it("accord : issue allowed et verdict allow", () => {
    const request = newRequest();
    expect(request.settle("allowed")).toEqual({
      outcome: "allowed",
      verdict: { behavior: "allow" },
    });
    expect(request.outcome).toBe("allowed");
    expect(request.isResolved).toBe(true);
  });

  it("refus avec raison : la raison est transmise à l'agent", () => {
    expect(newRequest().settle("denied", "pas ça")).toEqual({
      outcome: "denied",
      verdict: { behavior: "deny", message: "pas ça" },
    });
  });

  it("refus sans raison (ou vide) : message par défaut", () => {
    expect(newRequest().settle("denied")?.verdict).toEqual({
      behavior: "deny",
      message: DENY_DEFAULT_MESSAGE,
    });
    expect(newRequest().settle("denied", "")?.verdict).toEqual({
      behavior: "deny",
      message: DENY_DEFAULT_MESSAGE,
    });
  });

  it("délai dépassé : refus qui demande de ne pas réessayer", () => {
    const resolution = newRequest().settle("timeout");
    expect(resolution?.outcome).toBe("timeout");
    expect(resolution?.verdict).toEqual({ behavior: "deny", message: DENY_TIMEOUT_MESSAGE });
    expect(DENY_TIMEOUT_MESSAGE).toContain("Ne réessaie pas");
  });

  it("annulation : refus, la raison éventuelle est ignorée", () => {
    expect(newRequest().settle("cancelled", "ignorée")?.verdict).toEqual({
      behavior: "deny",
      message: DENY_CANCELLED_MESSAGE,
    });
  });

  it("la première issue l'emporte : une seconde résolution est sans effet", () => {
    const request = newRequest();
    request.settle("denied", "non");
    expect(request.settle("allowed")).toBeNull();
    expect(request.settle("timeout")).toBeNull();
    expect(request.outcome).toBe("denied");
  });
});
