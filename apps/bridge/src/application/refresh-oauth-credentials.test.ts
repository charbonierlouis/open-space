import { describe, expect, it, vi } from "vitest";
import { credentialKey, type OAuthCredential } from "../domain/tools/credential";
import { TOKEN_REFRESH_MARGIN_MS } from "../domain/tools/oauth/token-expiry";
import { assignCommand, createHarness } from "../testing/session-harness";
import { createToolHarness, remoteRef, type ToolHarness } from "../testing/tool-harness";
import type { LoadedTool } from "./select-session-tools";

const credentialOf = (over: Partial<OAuthCredential> = {}): OAuthCredential => ({
  kind: "oauth",
  accessToken: "AT-OLD",
  refreshToken: "RT-OLD",
  resource: "https://mcp.slack.example/mcp",
  authorizationServer: {
    issuer: "https://auth.slack.example",
    tokenEndpoint: "https://auth.slack.example/token",
  },
  client: { clientId: "client-1" },
  ...over,
});

/** Outil relié avec un identifiant `oauth` rangé, tel que `SelectSessionTools` le charge. */
function linkedWith(h: ToolHarness, credential: OAuthCredential): LoadedTool {
  const inspection = h.core.inspector.inspect(remoteRef());
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  h.registry.approve("slack", inspection.fingerprint);
  h.credentials.set(credentialKey("slack", inspection.fingerprint), credential);
  return h.core.selectSessionTools.execute([remoteRef()]).loaded[0]!;
}

const headersOf = (tool: LoadedTool) => (tool.launch.kind === "remote" ? tool.launch.headers : {});

describe("SelectSessionTools : identifiant oauth injecté en Bearer", () => {
  it("headers.Authorization: Bearer <jeton d'accès>", () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf());
    expect(headersOf(tool)).toEqual({ Authorization: "Bearer AT-OLD" });
  });
});

describe("RefreshOAuthCredentials : renouvellement avant chaque session", () => {
  it("jeton loin de l'échéance : rien n'est renouvelé", async () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf({ expiresAt: h.clock.now() + 3_600_000 }));
    expect(h.core.oauthRenewal.hasWork([tool])).toBe(false);
    const prepared = await h.core.oauthRenewal.prepare([tool]);
    expect(prepared).toEqual({ loaded: [tool], expired: [] });
    expect(h.oauth.tokens.refreshes).toEqual([]);
  });

  it("échéance inconnue : jamais de renouvellement préventif", () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf());
    expect(h.core.oauthRenewal.hasWork([tool])).toBe(false);
  });

  it("jeton proche de l'échéance : renouvelé, rangé, injecté dans la session", async () => {
    const h = createToolHarness();
    const tool = linkedWith(
      h,
      credentialOf({ expiresAt: h.clock.now() + TOKEN_REFRESH_MARGIN_MS }),
    );
    expect(h.core.oauthRenewal.hasWork([tool])).toBe(true);
    const prepared = await h.core.oauthRenewal.prepare([tool]);
    expect(h.oauth.tokens.refreshes).toEqual([
      {
        tokenEndpoint: "https://auth.slack.example/token",
        clientId: "client-1",
        refreshToken: "RT-OLD",
        resource: "https://mcp.slack.example/mcp",
      },
    ]);
    expect(headersOf(prepared.loaded[0]!)).toEqual({ Authorization: "Bearer AT-2" });
    expect(prepared.expired).toEqual([]);
    expect(h.credentials.get(tool.key)).toMatchObject({
      accessToken: "AT-2",
      refreshToken: "RT-2",
      expiresAt: h.clock.now() + 3_600_000,
    });
  });

  it("client préenregistré (#286) : renouvelé avec le même identifiant client et le même secret, sans nouvelle saisie", async () => {
    const h = createToolHarness();
    const tool = linkedWith(
      h,
      credentialOf({
        client: { clientId: "client-prereg", clientSecret: "SECRET-PREREG" },
        expiresAt: h.clock.now() + TOKEN_REFRESH_MARGIN_MS,
      }),
    );
    await h.core.oauthRenewal.prepare([tool]);
    expect(h.oauth.tokens.refreshes).toEqual([
      expect.objectContaining({ clientId: "client-prereg", clientSecret: "SECRET-PREREG" }),
    ]);
    expect(h.credentials.get(tool.key)).toMatchObject({
      accessToken: "AT-2",
      client: { clientId: "client-prereg", clientSecret: "SECRET-PREREG" },
    });
  });

  it("renouvellement impossible mais jeton encore valable : l'ancien est gardé", async () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf({ expiresAt: h.clock.now() + 1_000 }));
    h.oauth.tokens.refreshResult = { ok: false, reason: "unavailable" };
    const prepared = await h.core.oauthRenewal.prepare([tool]);
    expect(headersOf(prepared.loaded[0]!)).toEqual({ Authorization: "Bearer AT-OLD" });
    expect(prepared.expired).toEqual([]);
  });

  it("renouvellement refusé et jeton échu : expired, outil retiré de la session", async () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf({ expiresAt: h.clock.now() - 1 }));
    h.oauth.tokens.refreshResult = { ok: false, reason: "rejected" };
    const prepared = await h.core.oauthRenewal.prepare([tool]);
    expect(prepared.loaded).toEqual([]);
    expect(prepared.expired).toEqual([
      { toolId: "slack", status: "expired", message: "reconnectez ce connecteur" },
    ]);
    expect(h.core.health.get(tool.key)).toBe("expired");
    expect(h.publisher.ofKind("ToolStatusChanged").map((e) => e.report)).toEqual(prepared.expired);
  });

  it("jeton échu sans jeton de renouvellement : expired sans appel au service", async () => {
    const h = createToolHarness();
    const tool = linkedWith(
      h,
      credentialOf({ expiresAt: h.clock.now() - 1, refreshToken: undefined }),
    );
    const prepared = await h.core.oauthRenewal.prepare([tool]);
    expect(prepared.expired).toHaveLength(1);
    expect(h.oauth.tokens.refreshes).toEqual([]);
  });

  it("renouvellements simultanés du même outil : un seul appel au service", async () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf({ expiresAt: h.clock.now() }));
    let release!: () => void;
    h.oauth.tokens.holdRefresh = new Promise<void>((resolve) => (release = resolve));
    const first = h.core.oauthRenewal.prepare([tool]);
    const second = h.core.oauthRenewal.prepare([tool]);
    release();
    await Promise.all([first, second]);
    expect(h.oauth.tokens.refreshes).toHaveLength(1);
  });

  it("un identifiant rangé pendant le renouvellement n'est pas écrasé", async () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf({ expiresAt: h.clock.now() }));
    let release!: () => void;
    h.oauth.tokens.holdRefresh = new Promise<void>((resolve) => (release = resolve));
    const pending = h.core.oauthRenewal.prepare([tool]);
    const relinked = credentialOf({ accessToken: "AT-RELIE", refreshToken: "RT-RELIE" });
    h.credentials.set(tool.key, relinked);
    release();
    await pending;
    expect(h.credentials.get(tool.key)).toEqual(relinked);
  });

  it("un identifiant qui n'est pas oauth n'est jamais touché", async () => {
    const h = createToolHarness();
    const inspection = h.core.inspector.inspect(remoteRef());
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.registry.approve("slack", inspection.fingerprint);
    h.credentials.set(credentialKey("slack", inspection.fingerprint), {
      kind: "headers",
      headers: { Authorization: "Bearer k" },
    });
    const tool = h.core.selectSessionTools.execute([remoteRef()]).loaded[0]!;
    expect(h.core.oauthRenewal.hasWork([tool])).toBe(false);
  });

  it("aucun jeton dans les événements ni le journal après un renouvellement", async () => {
    const h = createToolHarness();
    const tool = linkedWith(h, credentialOf({ expiresAt: h.clock.now() }));
    h.oauth.tokens.refreshResult = { ok: false, reason: "rejected" };
    await h.core.oauthRenewal.prepare([tool]);
    const everything = JSON.stringify([h.publisher.events, h.logger.infos, h.logger.errors]);
    expect(everything).not.toContain("AT-OLD");
    expect(everything).not.toContain("RT-OLD");
  });
});

describe("AssignTask : renouvellement avant le lancement de la session", () => {
  it("jeton proche de l'échéance : la session reçoit le jeton renouvelé", async () => {
    const h = createHarness();
    const inspection = h.tools.core.inspector.inspect(remoteRef());
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.tools.registry.approve("slack", inspection.fingerprint);
    h.tools.credentials.set(
      credentialKey("slack", inspection.fingerprint),
      credentialOf({ expiresAt: h.tools.clock.now() }),
    );
    h.core.assignTask.execute(assignCommand({ tools: [remoteRef()] }));
    await vi.waitFor(() => expect(h.launcher.launches).toHaveLength(1));
    expect(h.launcher.launches[0]!.request.tools).toEqual([
      expect.objectContaining({ id: "slack", headers: { Authorization: "Bearer AT-2" } }),
    ]);
  });

  it("renouvellement impossible : la session démarre sans l'outil, qui est listé comme expired", async () => {
    const h = createHarness();
    const inspection = h.tools.core.inspector.inspect(remoteRef());
    if (inspection.outcome !== "ready") throw new Error("attendu : ready");
    h.tools.registry.approve("slack", inspection.fingerprint);
    h.tools.credentials.set(
      credentialKey("slack", inspection.fingerprint),
      credentialOf({ expiresAt: h.tools.clock.now() - 1 }),
    );
    h.tools.oauth.tokens.refreshResult = { ok: false, reason: "rejected" };
    h.core.assignTask.execute(assignCommand({ tools: [remoteRef()] }));
    await vi.waitFor(() => expect(h.launcher.launches).toHaveLength(1));
    const { request } = h.launcher.launches[0]!;
    expect(request.tools).toEqual([]);
    expect(request.unavailableTools).toEqual([
      { toolId: "slack", status: "expired", message: "reconnectez ce connecteur" },
    ]);
  });

  it("sans identifiant oauth : le lancement reste synchrone (aucune attente)", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    expect(h.launcher.launches).toHaveLength(1);
  });
});
