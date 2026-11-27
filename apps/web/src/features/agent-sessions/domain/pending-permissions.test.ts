import { describe, expect, it } from "vitest";
import {
  EMPTY_PENDING,
  MAX_PENDING_PERMISSIONS,
  activeRequests,
  applyToPending,
} from "./pending-permissions";
import type { PermissionRequest, SessionEvent } from "./session-events";

const request = (requestId: string, expiresAt = 10_000): PermissionRequest => ({
  requestId,
  agentId: "a1",
  taskId: "t1",
  toolUseId: `u-${requestId}`,
  tool: "Bash",
  title: "Exécuter : ls",
  input: { command: "ls" },
  truncated: false,
  expiresAt,
});
const requested = (r: PermissionRequest): SessionEvent => ({
  type: "permission_requested",
  request: r,
});

describe("PendingPermissions", () => {
  it("garde l'ordre d'arrivée", () => {
    let pending = applyToPending(EMPTY_PENDING, requested(request("r2")));
    pending = applyToPending(pending, requested(request("r1")));
    expect(activeRequests(pending, 0).map((r) => r.requestId)).toEqual(["r2", "r1"]);
  });

  it("dédoublonne par requestId (le bridge rejoue à chaque connexion)", () => {
    let pending = applyToPending(EMPTY_PENDING, requested(request("r1")));
    pending = applyToPending(pending, requested(request("r2")));
    const replayed = applyToPending(pending, requested(request("r1")));
    expect(replayed).toBe(pending);
    expect(activeRequests(replayed, 0)).toHaveLength(2);
  });

  it("retire la demande résolue (toute issue), pas les autres", () => {
    let pending = applyToPending(EMPTY_PENDING, requested(request("r1")));
    pending = applyToPending(pending, requested(request("r2")));
    pending = applyToPending(pending, {
      type: "permission_resolved",
      requestId: "r1",
      agentId: "a1",
      taskId: "t1",
      outcome: "denied",
    });
    expect(activeRequests(pending, 0).map((r) => r.requestId)).toEqual(["r2"]);
  });

  it("ignore la résolution d'une demande inconnue", () => {
    const pending = applyToPending(EMPTY_PENDING, requested(request("r1")));
    const same = applyToPending(pending, {
      type: "permission_resolved",
      requestId: "inconnue",
      agentId: "a1",
      taskId: "t1",
      outcome: "allowed",
    });
    expect(same).toBe(pending);
  });

  it("écarte à la lecture les demandes expirées (à l'instant exact aussi)", () => {
    let pending = applyToPending(EMPTY_PENDING, requested(request("vieille", 1_000)));
    pending = applyToPending(pending, requested(request("fraiche", 5_000)));
    expect(activeRequests(pending, 999).map((r) => r.requestId)).toEqual(["vieille", "fraiche"]);
    expect(activeRequests(pending, 1_000).map((r) => r.requestId)).toEqual(["fraiche"]);
  });

  it("n'accepte pas une demande déjà expirée", () => {
    const pending = applyToPending(EMPTY_PENDING, requested(request("r1", 1_000)));
    expect(activeRequests(pending, 2_000)).toEqual([]);
  });

  it(`borne à ${MAX_PENDING_PERMISSIONS} demandes en abandonnant les plus anciennes`, () => {
    let pending = EMPTY_PENDING;
    for (let i = 0; i < MAX_PENDING_PERMISSIONS + 5; i += 1) {
      pending = applyToPending(pending, requested(request(`r${i}`)));
    }
    const ids = activeRequests(pending, 0).map((r) => r.requestId);
    expect(ids).toHaveLength(MAX_PENDING_PERMISSIONS);
    expect(ids[0]).toBe("r5");
    expect(ids.at(-1)).toBe(`r${MAX_PENDING_PERMISSIONS + 4}`);
  });

  it("est vidé quand l'ordinateur n'est plus relié", () => {
    const pending = applyToPending(EMPTY_PENDING, requested(request("r1")));
    expect(applyToPending(pending, { type: "unlinked" })).toEqual([]);
  });

  it("n'est pas touché par le snapshot (le bridge rejoue les demandes après lui)", () => {
    const pending = applyToPending(EMPTY_PENDING, requested(request("r1")));
    const same = applyToPending(pending, {
      type: "snapshot",
      snapshot: { capacity: 1, running: [] },
    });
    expect(same).toBe(pending);
  });
});
