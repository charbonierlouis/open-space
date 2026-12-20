import { describe, expect, it, vi } from "vitest";
import { credentialKey } from "../domain/tools/credential";
import { oauthDiscovery } from "../testing/fake-oauth-ports";
import { createToolHarness, remoteRef, stdioRef, type ToolHarness } from "../testing/tool-harness";
import { OAUTH_BROWSER_TIMEOUT_MS } from "./connect-tool-with-oauth";

const ORIGIN = "https://app.example";

const statuses = (h: ToolHarness): string[] =>
  h.publisher.ofKind("ToolStatusChanged").map(({ report }) => `${report.toolId}:${report.status}`);

const lastReport = (h: ToolHarness) => h.publisher.ofKind("ToolStatusChanged").at(-1)!.report;

function protectedByOAuth(h: ToolHarness): void {
  h.oauth.discovery.result = oauthDiscovery();
}

/** L'utilisateur se connecte chez le service : retour avec le bon `state`. */
function userSignsIn(h: ToolHarness): void {
  h.oauth.browser.onOpen = (url) =>
    h.oauth.receiver.last.deliver({
      kind: "callback",
      code: "CODE-1",
      state: url.searchParams.get("state") ?? "",
    });
}

const fingerprintOf = (h: ToolHarness): string => {
  const inspection = h.core.inspector.inspect(remoteRef());
  if (inspection.outcome !== "ready") throw new Error("attendu : ready");
  return inspection.fingerprint;
};

describe("LinkTool : connexion OAuth d'un connecteur distant (#191)", () => {
  it("parcours nominal : accord local, connecting, navigateur, jeton rangé, empreinte autorisée, linked", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    userSignsIn(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);

    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    expect(h.consent.asked[0]).toMatchObject({ collects: "none" });
    expect(h.consent.asked[0]!.title).toContain("mcp.slack.example");
    expect(statuses(h)).toEqual(["slack:awaiting_local_approval"]);
    expect(h.oauth.browser.opened).toEqual([]);
    expect(h.registry.approvals.size).toBe(0);

    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(statuses(h)).toEqual([
      "slack:awaiting_local_approval",
      "slack:connecting",
      "slack:linked",
    ]);
    expect(h.publisher.ofKind("ToolStatusChanged")[1]!.report.message).toMatch(/navigateur/);
    expect(h.credentials.get(credentialKey("slack", fingerprintOf(h)))).toMatchObject({
      kind: "oauth",
      accessToken: "AT-1",
      refreshToken: "RT-1",
    });
    expect(h.registry.approvedFingerprint("slack")).toBe(fingerprintOf(h));
    expect(h.oauth.receiver.last.closed).toBe(true);
  });

  it("aucun jeton dans les événements ni dans le journal", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    userSignsIn(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    const everything = JSON.stringify([h.publisher.events, h.logger.infos, h.logger.errors]);
    for (const secret of ["AT-1", "RT-1", "CODE-1", "state-1", "verifier-1", "secret-path"]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("confirmation locale refusée : unlinked, aucune page ouverte, rien de rangé", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: false });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(lastReport(h).message).toBe("connexion refusée sur l'ordinateur");
    expect(h.oauth.browser.opened).toEqual([]);
    expect(h.registry.approvals.size).toBe(0);
    expect(h.credentials.entries.size).toBe(0);
  });

  it("confirmation locale expirée : unlinked avec le message de délai, aucune page ouverte", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: false, reason: "timeout" });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(lastReport(h).message).toBe("délai dépassé : relancez la connexion");
    expect(h.oauth.browser.opened).toEqual([]);
  });

  it("bridge sans accord local interactif : awaiting_local_approval avec message, ni découverte ni navigateur", () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.consent.interactive = false;
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    expect(statuses(h)).toEqual(["slack:awaiting_local_approval"]);
    expect(lastReport(h).message).toBeTruthy();
    expect(h.oauth.discovery.calls).toEqual([]);
    expect(h.oauth.browser.opened).toEqual([]);
  });

  it("state différent : unlinked, rien de rangé ni d'autorisé", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.oauth.browser.onOpen = () =>
      h.oauth.receiver.last.deliver({ kind: "callback", code: "CODE-1", state: "autre" });
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(h.credentials.entries.size).toBe(0);
    expect(h.registry.approvals.size).toBe(0);
    expect(h.oauth.tokens.exchanges).toEqual([]);
  });

  it("access_denied : unlinked « connexion refusée chez le service »", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.oauth.browser.onOpen = (url) =>
      h.oauth.receiver.last.deliver({
        kind: "callback",
        error: "access_denied",
        state: url.searchParams.get("state") ?? "",
      });
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(lastReport(h).message).toBe("connexion refusée chez le service");
  });

  it("pas de retour en 5 minutes : unlinked « délai dépassé : relancez la connexion »", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(h.oauth.browser.opened).toHaveLength(1));
    expect(h.scheduler.pendingDelays).toEqual([OAUTH_BROWSER_TIMEOUT_MS]);
    h.scheduler.fireAll();
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(lastReport(h).message).toBe("délai dépassé : relancez la connexion");
    expect(h.oauth.receiver.last.closed).toBe(true);
  });

  describe("sans enregistrement dynamique (#286) : jamais la clé fixe", () => {
    const withoutRegistration = () =>
      oauthDiscovery({
        authorizationServer: {
          issuer: "https://auth.slack.example",
          authorizationEndpoint: "https://auth.slack.example/authorize",
          tokenEndpoint: "https://auth.slack.example/token",
        },
      });

    it.each([[19], [18]])(
      "v%i : demande du client préenregistré, puis liaison (jeton rangé avec ce client)",
      async (protocolVersion) => {
        const h = createToolHarness();
        h.oauth.discovery.result = withoutRegistration();
        userSignsIn(h);
        h.core.linkTool.execute(remoteRef(), ORIGIN, { protocolVersion });
        await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
        expect(h.consent.asked[0]!.collects).toBe("oauth_client");
        expect(h.oauth.browser.opened).toEqual([]);
        h.consent.answer({ approved: true, oauthClient: { clientId: "mon-client" } });
        await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
        expect(statuses(h)).toEqual([
          "slack:awaiting_local_approval",
          "slack:connecting",
          "slack:linked",
        ]);
        expect(h.credentials.get(credentialKey("slack", fingerprintOf(h)))).toMatchObject({
          kind: "oauth",
          client: { clientId: "mon-client" },
        });
        expect(h.consent.asked.every((p) => p.collects !== "access_key")).toBe(true);
      },
    );

    it("métadonnées refusées : unlinked avec un message du bridge, jamais la clé fixe", async () => {
      const h = createToolHarness();
      h.oauth.discovery.result = { kind: "unsupported" };
      h.core.linkTool.execute(remoteRef(), ORIGIN, { protocolVersion: 19 });
      await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
      expect(lastReport(h).message).toBeTruthy();
      expect(h.consent.asked).toHaveLength(0);
      expect(h.oauth.browser.opened).toEqual([]);
      expect(h.registry.approvals.size).toBe(0);
    });

    it("saisie refusée : unlinked, aucune clé fixe proposée ensuite, rien de rangé", async () => {
      const h = createToolHarness();
      h.oauth.discovery.result = withoutRegistration();
      h.core.linkTool.execute(remoteRef(), ORIGIN);
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
      h.consent.answer({ approved: false });
      await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
      expect(lastReport(h).message).toBe("connexion refusée sur l'ordinateur");
      expect(h.consent.asked).toHaveLength(1);
      expect(h.credentials.get(credentialKey("slack", fingerprintOf(h)))).toBeUndefined();
      expect(h.registry.approvals.size).toBe(0);
    });

    it("délai dépassé : unlinked « délai dépassé »", async () => {
      const h = createToolHarness();
      h.oauth.discovery.result = withoutRegistration();
      h.core.linkTool.execute(remoteRef(), ORIGIN);
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
      h.consent.answer({ approved: false, reason: "timeout" });
      await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
      expect(lastReport(h).message).toBe("délai dépassé : relancez la connexion");
    });

    it("enregistrement refusé par le service : demande du client, jamais la clé fixe", async () => {
      const h = createToolHarness();
      protectedByOAuth(h);
      h.oauth.registrar.result = { ok: false };
      h.core.linkTool.execute(remoteRef(), ORIGIN);
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
      h.consent.answer({ approved: true });
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
      expect(h.consent.asked.map((p) => p.collects)).toEqual(["none", "oauth_client"]);
      h.consent.answer({ approved: false });
      await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    });

    it("un client déjà rangé est réutilisé en reliant de nouveau (sans nouvelle saisie)", async () => {
      const h = createToolHarness();
      h.oauth.discovery.result = withoutRegistration();
      userSignsIn(h);
      h.core.linkTool.execute(remoteRef(), ORIGIN);
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
      h.consent.answer({ approved: true, oauthClient: { clientId: "mon-client" } });
      await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
      // Jeton révoqué : le service le refuse, on relie de nouveau.
      h.core.health.set(credentialKey("slack", fingerprintOf(h)), "expired");
      h.core.linkTool.execute(remoteRef(), ORIGIN);
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
      expect(h.consent.asked[1]!.collects).toBe("none");
      h.consent.answer({ approved: true });
      await vi.waitFor(() =>
        expect(statuses(h).filter((x) => x === "slack:linked")).toHaveLength(2),
      );
      expect(h.consent.asked).toHaveLength(2);
    });

    it("ni identifiant client ni secret dans les événements ni dans le journal", async () => {
      const h = createToolHarness();
      h.oauth.discovery.result = withoutRegistration();
      userSignsIn(h);
      h.core.linkTool.execute(remoteRef(), ORIGIN);
      await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
      h.consent.answer({
        approved: true,
        oauthClient: { clientId: "CLIENT-ID-XYZ", clientSecret: "CLIENT-SECRET-XYZ" },
      });
      await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
      const everything = JSON.stringify([h.publisher.events, h.logger.infos, h.logger.errors]);
      for (const secret of ["CLIENT-ID-XYZ", "CLIENT-SECRET-XYZ", "AT-1", "RT-1", "CODE-1"]) {
        expect(everything).not.toContain(secret);
      }
    });
  });

  it("une panne inattendue du cas d'usage OAuth : unlinked, la file continue", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.oauth.secrets.newState = () => {
      throw new Error("aléa indisponible");
    };
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(h.core.linkTool.isAwaiting("slack", fingerprintOf(h))).toBe(false);
    expect(h.logger.errors).toHaveLength(1);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
  });

  it("method access_key : ni découverte ni navigateur, clé saisie sur l'ordinateur (quelle que soit la version)", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN, { method: "access_key", protocolVersion: 19 });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    expect(h.consent.asked[0]!.collects).toBe("access_key");
    expect(h.oauth.discovery.calls).toEqual([]);
    h.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer k" } },
    });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(h.oauth.browser.opened).toEqual([]);
  });

  it("connecteur sans OAuth : comportement d'avant (demande de clé)", async () => {
    const h = createToolHarness();
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    expect(h.consent.asked[0]!.collects).toBe("access_key");
    expect(h.oauth.discovery.calls).toEqual(["https://mcp.slack.example/mcp"]);
  });

  it("commande locale : aucune découverte", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    expect(h.oauth.discovery.calls).toEqual([]);
  });

  it("doublons fusionnés : une seule découverte, une seule demande, connecting rappelé pendant le navigateur", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    expect(h.consent.asked).toHaveLength(1);
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(h.oauth.browser.opened).toHaveLength(1));
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    expect(statuses(h).at(-1)).toBe("slack:connecting");
    expect(h.core.linkTool.isConnecting("slack", fingerprintOf(h))).toBe(true);
    expect(h.oauth.discovery.calls).toHaveLength(1);
    expect(h.oauth.browser.opened).toHaveLength(1);
    userSignsIn(h);
    h.oauth.receiver.last.deliver({
      kind: "callback",
      code: "CODE-1",
      state: new URL(h.oauth.browser.opened[0]!).searchParams.get("state")!,
    });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(h.core.linkTool.isConnecting("slack", fingerprintOf(h))).toBe(false);
  });

  it("la connexion partage la file : un autre outil attend la fin de la connexion", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    h.core.linkTool.execute(stdioRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(h.oauth.browser.opened).toHaveLength(1));
    expect(h.consent.asked).toHaveLength(1);
    h.oauth.receiver.last.deliver({ kind: "callback", error: "access_denied" });
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(2));
  });

  it("arrêt du bridge pendant la connexion : abandon, unlinked, serveur fermé", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(h.oauth.browser.opened).toHaveLength(1));
    h.core.abort();
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(h.oauth.receiver.last.closed).toBe(true);
    expect(h.credentials.entries.size).toBe(0);
  });

  it("écriture du coffre impossible : unlinked, jeton jamais cité", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    userSignsIn(h);
    h.credentials.failOnSet = new Error("disque plein AT-1");
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:unlinked"));
    expect(h.registry.approvals.size).toBe(0);
    expect(JSON.stringify([h.logger.errors, h.publisher.events])).not.toContain("AT-1");
  });

  it("outil expiré rechoisi : la connexion OAuth repart et remplace l'ancien jeton", async () => {
    const h = createToolHarness();
    protectedByOAuth(h);
    userSignsIn(h);
    const fingerprint = fingerprintOf(h);
    h.registry.approve("slack", fingerprint);
    h.credentials.set(credentialKey("slack", fingerprint), {
      kind: "headers",
      headers: { Authorization: "Bearer vieux" },
    });
    h.core.health.set(credentialKey("slack", fingerprint), "expired");
    h.core.linkTool.execute(remoteRef(), ORIGIN);
    await vi.waitFor(() => expect(h.consent.asked).toHaveLength(1));
    h.consent.answer({ approved: true });
    await vi.waitFor(() => expect(statuses(h).at(-1)).toBe("slack:linked"));
    expect(h.credentials.get(credentialKey("slack", fingerprint))).toMatchObject({ kind: "oauth" });
    expect(h.core.health.get(credentialKey("slack", fingerprint))).toBeUndefined();
  });
});
