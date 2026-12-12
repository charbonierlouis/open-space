import {
  MAX_TOOL_PROBES_PER_WINDOW,
  TOOL_PROBE_DEADLINE_MS,
  TOOL_PROBE_WINDOW_MS,
} from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../testing/fake-clock";
import { FakeLogger } from "../testing/fake-logger";
import { FakeMcpAuthDiscovery, oauthDiscovery } from "../testing/fake-oauth-ports";
import {
  exchange,
  FakeMcpServerProbe,
  INITIALIZE_REPLY,
  openEventStream,
  openInitialize,
} from "../testing/fake-probe-ports";
import { ManualScheduler } from "../testing/manual-scheduler";
import { ProbeTransportError } from "./ports/mcp-server-probe";
import { ProbeMcpServer } from "./probe-mcp-server";

const URL_OK = "https://mcp.example/mcp";

let probe: FakeMcpServerProbe;
let discovery: FakeMcpAuthDiscovery;
let clock: FakeClock;
let scheduler: ManualScheduler;
let logger: FakeLogger;
let useCase: ProbeMcpServer;

beforeEach(() => {
  probe = new FakeMcpServerProbe();
  discovery = new FakeMcpAuthDiscovery();
  clock = new FakeClock(1_000);
  scheduler = new ManualScheduler();
  logger = new FakeLogger();
  useCase = new ProbeMcpServer({ probe, discovery, clock, scheduler, logger });
});

const never = () => new Promise<never>(() => undefined);

describe("ProbeMcpServer : refus avant toute requête", () => {
  it("http: vers un hôte non local : invalid, aucune requête", async () => {
    expect(await useCase.execute("c1", "http://mcp.example/mcp")).toEqual({ outcome: "invalid" });
    expect(probe.calls).toEqual([]);
    expect(discovery.challenges).toEqual([]);
  });

  it.each(["https://10.0.0.5/mcp", "https://192.168.1.2/mcp", "https://[fd00::1]/mcp"])(
    "%s : forbidden_address, aucune requête",
    async (url) => {
      expect(await useCase.execute("c1", url)).toEqual({ outcome: "forbidden_address" });
      expect(probe.calls).toEqual([]);
    },
  );

  it("les refus ne consomment aucun budget", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    for (let i = 0; i < MAX_TOOL_PROBES_PER_WINDOW * 2; i += 1) {
      await useCase.execute("c1", "http://mcp.example/mcp");
      await useCase.execute("c1", "https://10.0.0.5/mcp");
    }
    expect((await useCase.execute("c1", URL_OK)).outcome).toBe("open");
  });
});

describe("ProbeMcpServer : issues", () => {
  it("serveur ouvert en HTTP : transport http et nom annoncé (le titre), rien d'autre", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    expect(await useCase.execute("c1", URL_OK)).toEqual({
      outcome: "open",
      transport: "http",
      serverName: "Acme",
    });
    expect(probe.calls).toEqual([`initialize ${URL_OK}`]);
  });

  it("le nom annoncé est neutralisé et coupé", async () => {
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: "x", serverInfo: { name: `a\u001b[2Jb${"c".repeat(500)}` } },
    });
    probe.onInitialize = () => Promise.resolve(openInitialize({ body }));
    const result = await useCase.execute("c1", URL_OK);
    expect(result.outcome).toBe("open");
    const name = (result as { serverName?: string }).serverName ?? "";
    expect(name).toContain("[U+001B]");
    expect(name).not.toContain("\u001b");
    expect(Array.from(name).length).toBeLessThanOrEqual(80);
  });

  it("aucun corps de réponse ne remonte, même pour un refus", async () => {
    probe.onInitialize = () =>
      Promise.resolve(exchange(200, { contentType: "text/html", body: "SECRET-CORPS <html>" }));
    const result = await useCase.execute("c1", URL_OK);
    expect(result).toEqual({ outcome: "not_mcp" });
    expect(JSON.stringify([result, logger.infos, logger.errors])).not.toContain("SECRET");
  });

  it("401 avec métadonnées OAuth valides : oauth, sans transport (le POST le cache)", async () => {
    probe.onInitialize = () =>
      Promise.resolve(exchange(401, { wwwAuthenticate: 'Bearer resource_metadata="https://x/y"' }));
    discovery.result = oauthDiscovery();
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "oauth" });
    expect(discovery.challenges).toEqual([
      { url: URL_OK, challenge: 'Bearer resource_metadata="https://x/y"' },
    ]);
    expect(probe.calls).toEqual([`initialize ${URL_OK}`]);
  });

  it.each([{ kind: "none" as const }, { kind: "unsupported" as const }])(
    "401 sans métadonnées exploitables (%j) : key_required",
    async (result) => {
      probe.onInitialize = () => Promise.resolve(exchange(401));
      discovery.result = result;
      expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "key_required" });
    },
  );

  it("401 dont la découverte échoue : key_required (comme tool.link)", async () => {
    probe.onInitialize = () => Promise.resolve(exchange(401));
    discovery.failure = new Error("réseau");
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "key_required" });
  });

  it("403 : key_required, sans interroger la découverte", async () => {
    probe.onInitialize = () => Promise.resolve(exchange(403));
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "key_required" });
    expect(discovery.challenges).toEqual([]);
  });

  it.each([429, 500, 503])("%i : unreachable, sans repli SSE", async (status) => {
    probe.onInitialize = () => Promise.resolve(exchange(status));
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "unreachable" });
    expect(probe.calls).toEqual([`initialize ${URL_OK}`]);
  });

  it.each([
    ["network", "unreachable"],
    ["timeout", "unreachable"],
    ["aborted", "unreachable"],
    ["too_large", "not_mcp"],
    ["redirect_refused", "not_mcp"],
  ] as const)("échec %s : %s", async (reason, outcome) => {
    probe.onInitialize = () => Promise.reject(new ProbeTransportError(reason));
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome });
  });

  it("erreur inattendue : unreachable", async () => {
    probe.onInitialize = () => Promise.reject(new Error("boum"));
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "unreachable" });
  });
});

describe("ProbeMcpServer : ancien transport SSE", () => {
  beforeEach(() => {
    probe.onInitialize = () => Promise.resolve(exchange(404));
  });

  it("404 puis flux endpoint : open en sse, sans nom, après le POST", async () => {
    probe.onEventStream = () => Promise.resolve(openEventStream());
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "open", transport: "sse" });
    expect(probe.calls).toEqual([`initialize ${URL_OK}`, `events ${URL_OK}`]);
  });

  it("GET 401 avec métadonnées valides : oauth en sse", async () => {
    probe.onEventStream = () => Promise.resolve(exchange(401, { wwwAuthenticate: "Bearer" }));
    discovery.result = oauthDiscovery();
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "oauth", transport: "sse" });
  });

  it("GET 401 sans métadonnées : key_required en sse ; GET 403 : idem", async () => {
    probe.onEventStream = () => Promise.resolve(exchange(401));
    expect(await useCase.execute("c1", URL_OK)).toEqual({
      outcome: "key_required",
      transport: "sse",
    });
    probe.onEventStream = () => Promise.resolve(exchange(403));
    useCase.release("c1");
    expect(await useCase.execute("c1", URL_OK)).toEqual({
      outcome: "key_required",
      transport: "sse",
    });
  });

  it("GET 404 : not_mcp", async () => {
    probe.onEventStream = () => Promise.resolve(exchange(404));
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "not_mcp" });
  });

  it("GET qui échoue sur le réseau : unreachable", async () => {
    probe.onEventStream = () => Promise.reject(new ProbeTransportError("network"));
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "unreachable" });
  });
});

describe("ProbeMcpServer : trace chez le serveur", () => {
  const tick = () => Promise.resolve();

  it("ferme la session annoncée par un DELETE, sans attendre", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize({ sessionId: "sess-1" }));
    await useCase.execute("c1", URL_OK);
    await tick();
    expect(probe.calls).toEqual([`initialize ${URL_OK}`, `end ${URL_OK} sess-1`]);
  });

  it("un échec du DELETE est ignoré", async () => {
    probe.endFailure = new Error("405");
    probe.onInitialize = () => Promise.resolve(openInitialize({ sessionId: "sess-1" }));
    expect((await useCase.execute("c1", URL_OK)).outcome).toBe("open");
    await tick();
    expect(logger.errors).toEqual([]);
  });

  it.each(["a b", "x".repeat(257), "a\r\nB: c", ""])(
    "identifiant de session non conforme (%j) : aucun DELETE",
    async (sessionId) => {
      probe.onInitialize = () => Promise.resolve(openInitialize({ sessionId }));
      await useCase.execute("c1", URL_OK);
      await tick();
      expect(probe.calls).toEqual([`initialize ${URL_OK}`]);
    },
  );

  it("pas de session annoncée par un refus : aucun DELETE", async () => {
    probe.onInitialize = () => Promise.resolve(exchange(403, { sessionId: "sess-1" }));
    await useCase.execute("c1", URL_OK);
    await tick();
    expect(probe.calls).toEqual([`initialize ${URL_OK}`]);
  });

  it("jamais plus que initialize (puis GET SSE) : aucun autre appel", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    await useCase.execute("c1", URL_OK);
    expect(probe.calls.every((call) => /^(initialize|events|end) /.test(call))).toBe(true);
  });
});

describe("ProbeMcpServer : délai", () => {
  it("armé à TOOL_PROBE_DEADLINE_MS ; au-delà : unreachable et requête interrompue", async () => {
    probe.onInitialize = never;
    const pending = useCase.execute("c1", URL_OK);
    expect(scheduler.pendingDelays).toEqual([TOOL_PROBE_DEADLINE_MS]);
    scheduler.fireAll();
    expect(await pending).toEqual({ outcome: "unreachable" });
    expect(probe.signals[0]?.aborted).toBe(true);
  });

  it("la minuterie est annulée quand la sonde se termine à temps", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    await useCase.execute("c1", URL_OK);
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("une sonde interrompue libère sa place (budget de la connexion et du bridge)", async () => {
    probe.onInitialize = never;
    const pending = useCase.execute("c1", URL_OK);
    scheduler.fireAll();
    await pending;
    probe.onInitialize = () => Promise.resolve(openInitialize());
    expect((await useCase.execute("c1", URL_OK)).outcome).toBe("open");
  });
});

describe("ProbeMcpServer : budget", () => {
  it("MAX_TOOL_PROBES_PER_WINDOW sondes par fenêtre, puis rate_limited sans requête", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    for (let i = 0; i < MAX_TOOL_PROBES_PER_WINDOW; i += 1) {
      expect((await useCase.execute("c1", URL_OK)).outcome).toBe("open");
    }
    const before = probe.calls.length;
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "rate_limited" });
    expect(probe.calls).toHaveLength(before);
    clock.advance(TOOL_PROBE_WINDOW_MS);
    expect((await useCase.execute("c1", URL_OK)).outcome).toBe("open");
  });

  it("le budget est propre à chaque connexion", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    for (let i = 0; i < MAX_TOOL_PROBES_PER_WINDOW; i += 1) await useCase.execute("c1", URL_OK);
    expect((await useCase.execute("c2", URL_OK)).outcome).toBe("open");
  });

  it("une sonde à la fois par connexion", async () => {
    probe.onInitialize = never;
    void useCase.execute("c1", URL_OK);
    expect(await useCase.execute("c1", URL_OK)).toEqual({ outcome: "rate_limited" });
    expect(probe.calls).toEqual([`initialize ${URL_OK}`]);
  });

  it("quatre sondes en cours au plus pour tout le bridge", async () => {
    probe.onInitialize = never;
    for (const id of ["c1", "c2", "c3", "c4"]) void useCase.execute(id, URL_OK);
    expect(await useCase.execute("c5", URL_OK)).toEqual({ outcome: "rate_limited" });
    expect(probe.calls).toHaveLength(4);
  });

  it("release : interrompt la sonde en cours et oublie le budget de la connexion", async () => {
    probe.onInitialize = never;
    const pending = useCase.execute("c1", URL_OK);
    useCase.release("c1");
    expect(probe.signals[0]?.aborted).toBe(true);
    await pending;
    probe.onInitialize = () => Promise.resolve(openInitialize());
    for (let i = 0; i < MAX_TOOL_PROBES_PER_WINDOW; i += 1) {
      expect((await useCase.execute("c1", URL_OK)).outcome).toBe("open");
    }
  });
});

describe("ProbeMcpServer : journal", () => {
  it("n'écrit que l'issue, jamais l'adresse ni le nom", async () => {
    probe.onInitialize = () => Promise.resolve(openInitialize());
    await useCase.execute("c1", "https://secret-host.example/mcp/segment");
    expect(logger.infos).toHaveLength(1);
    expect(logger.infos[0]).toContain("open");
    const logged = JSON.stringify(logger.infos);
    expect(logged).not.toContain("secret-host");
    expect(logged).not.toContain("Acme");
    expect(logged).not.toContain(INITIALIZE_REPLY);
  });

  it.each(["http://mcp.example/mcp", "https://10.0.0.5/mcp"])(
    "un refus avant toute requête (%s) n'écrit rien : il ne consomme aucun budget",
    async (url) => {
      await useCase.execute("c1", url);
      expect(logger.infos).toEqual([]);
    },
  );

  it("un refus de budget n'écrit rien non plus", async () => {
    probe.onInitialize = never;
    void useCase.execute("c1", URL_OK);
    logger.infos.length = 0;
    await useCase.execute("c1", URL_OK);
    expect(logger.infos).toEqual([]);
  });
});
