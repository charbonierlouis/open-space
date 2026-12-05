import { describe, expect, it } from "vitest";
import { CONSENT_CHANNELS } from "./consent-channels";
import { CONSENT_API_NAME, exposeConsentApi } from "./consent-bridge-api";

function setup() {
  const exposed: Record<string, Record<string, unknown>> = {};
  const invoked: Array<{ channel: string; args: unknown[] }> = [];
  const sent: Array<{ channel: string; args: unknown[] }> = [];
  exposeConsentApi(
    {
      exposeInMainWorld: (name, api) => void (exposed[name] = api as Record<string, unknown>),
    },
    {
      invoke: async (channel, ...args) => {
        invoked.push({ channel, args });
        return { ok: true };
      },
      send: (channel, ...args) => void sent.push({ channel, args }),
    },
  );
  return { exposed, invoked, sent };
}

describe("préchargement de la fenêtre d'accord", () => {
  it("n'expose qu'un objet nommé, avec load, submit et cancel — rien d'autre", () => {
    const { exposed } = setup();
    expect(Object.keys(exposed)).toEqual([CONSENT_API_NAME]);
    expect(Object.keys(exposed[CONSENT_API_NAME]!).sort()).toEqual(["cancel", "load", "submit"]);
  });

  it("load, submit et cancel ne font qu'appeler leurs canaux dédiés", async () => {
    const { exposed, invoked, sent } = setup();
    const api = exposed[CONSENT_API_NAME] as {
      load(): Promise<unknown>;
      submit(input: unknown): Promise<unknown>;
      cancel(): void;
    };
    await api.load();
    await api.submit({ key: "k" });
    api.cancel();
    expect(invoked).toEqual([
      { channel: CONSENT_CHANNELS.load, args: [] },
      { channel: CONSENT_CHANNELS.submit, args: [{ key: "k" }] },
    ]);
    expect(sent).toEqual([{ channel: CONSENT_CHANNELS.cancel, args: [] }]);
  });
});
