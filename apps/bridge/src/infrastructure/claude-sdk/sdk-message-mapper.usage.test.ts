import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { mapSdkMessage, type RateLimitState } from "./sdk-message-mapper";

const sdk = (message: unknown, state: RateLimitState = {}) =>
  mapSdkMessage(message as SDKMessage, state);

const rateLimitEvent = (info: Record<string, unknown>) => ({
  type: "rate_limit_event",
  rate_limit_info: info,
  uuid: "u",
  session_id: "s",
});

describe("mapSdkMessage — rate_limit_event (#15)", () => {
  it("la fenêtre limitante : fraction et secondes telles que le SDK les donne", () => {
    expect(
      sdk(
        rateLimitEvent({
          status: "allowed_warning",
          rateLimitType: "five_hour",
          utilization: 0.83,
          resetsAt: 1_700_003_600,
        }),
      ),
    ).toEqual([
      {
        kind: "rate_limit",
        readings: [
          {
            limit: "five_hour",
            utilization: 0.83,
            resetsAt: 1_700_003_600,
            status: "allowed_warning",
          },
        ],
      },
    ]);
  });

  it("les limites hebdomadaires par modèle sont des limites « scoped »", () => {
    const [message] = sdk(rateLimitEvent({ status: "rejected", rateLimitType: "seven_day_opus" }));
    expect(message).toEqual({
      kind: "rate_limit",
      readings: [{ limit: "seven_day_scoped", status: "rejected" }],
    });
  });

  it("lit unifiedWindows (non documenté) défensivement, la fenêtre limitante en dernier", () => {
    const [message] = sdk(
      rateLimitEvent({
        status: "allowed",
        rateLimitType: "five_hour",
        utilization: 0.1,
        unifiedWindows: {
          five_hour: { utilization: 0.1, resetsAt: 100, status: "allowed" },
          seven_day: { utilization: 0.6, resetsAt: 200 },
          seven_day_overage_included: { utilization: 0.2, resetsAt: 300, surpassedThreshold: 0.1 },
          autre: { utilization: 5 },
        },
      }),
    );
    expect(message).toEqual({
      kind: "rate_limit",
      readings: [
        { limit: "five_hour", utilization: 0.1, resetsAt: 100, status: "allowed" },
        { limit: "seven_day", utilization: 0.6, resetsAt: 200 },
        { limit: "seven_day_scoped", utilization: 0.2, resetsAt: 300 },
        { limit: "five_hour", utilization: 0.1, status: "allowed" },
      ],
    });
  });

  it("ignore les valeurs de mauvais type et unifiedWindows mal formé", () => {
    expect(
      sdk(
        rateLimitEvent({
          status: "allowed",
          rateLimitType: "five_hour",
          utilization: "beaucoup",
          resetsAt: "demain",
          unifiedWindows: "n'importe quoi",
        }),
      ),
    ).toEqual([{ kind: "rate_limit", readings: [{ limit: "five_hour", status: "allowed" }] }]);
    expect(sdk(rateLimitEvent({ status: "allowed", unifiedWindows: { five_hour: null } }))).toEqual(
      [],
    );
  });

  it("l'overage n'est pas une fenêtre de limite : ignoré", () => {
    expect(sdk(rateLimitEvent({ status: "rejected", rateLimitType: "overage" }))).toEqual([]);
  });

  it("un événement sans rate_limit_info ne casse rien", () => {
    expect(sdk({ type: "rate_limit_event" })).toEqual([]);
  });

  it("retient la fenêtre refusée pour la coupure qui suit", () => {
    const state: RateLimitState = {};
    sdk(rateLimitEvent({ status: "rejected", rateLimitType: "seven_day", resetsAt: 900 }), state);
    expect(state.limiting).toEqual({ limit: "seven_day", status: "rejected", resetsAt: 900 });
  });
});

describe("mapSdkMessage — message assistant en erreur rate_limit (#15)", () => {
  const limited = (extra: Record<string, unknown> = {}) => ({
    type: "assistant",
    parent_tool_use_id: null,
    error: "rate_limit",
    message: { content: [{ type: "text", text: "You've hit your limit" }] },
    ...extra,
  });

  it("fenêtre refusée puis fin de tâche usage_limit (le texte anglais de la CLI n'est pas relayé)", () => {
    const out = sdk(
      limited({
        rate_limit_info: { status: "rejected", rateLimitType: "seven_day", resetsAt: 500 },
      }),
    );
    expect(out).toEqual([
      { kind: "rate_limit", readings: [{ limit: "seven_day", status: "rejected", resetsAt: 500 }] },
      { kind: "failed", reason: "usage_limit", message: "limite d'utilisation atteinte" },
    ]);
  });

  it("sans rate_limit_info : la dernière fenêtre refusée vue dans le flux", () => {
    const state: RateLimitState = {};
    sdk(rateLimitEvent({ status: "rejected", rateLimitType: "five_hour", resetsAt: 700 }), state);
    expect(sdk(limited(), state)[0]).toEqual({
      kind: "rate_limit",
      readings: [{ limit: "five_hour", status: "rejected", resetsAt: 700 }],
    });
  });

  it("sans indication d'abonnement (429 d'une clé d'API) : ni limite ni usage_limit", () => {
    const out = sdk(limited());
    expect(out.some((m) => m.kind === "rate_limit" || m.kind === "failed")).toBe(false);
  });

  it("une erreur d'un sous-agent n'arrête pas la tâche", () => {
    expect(sdk(limited({ parent_tool_use_id: "toolu_1" }))).toEqual([]);
  });

  it("les autres erreurs d'assistant ne sont pas une limite", () => {
    expect(sdk(limited({ error: "overloaded" }))).toEqual([
      { kind: "text", text: "You've hit your limit" },
    ]);
  });
});
