import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  FixedRedirectOpening,
  LoopbackRedirect,
  LoopbackRedirectReceiver,
  RedirectOutcome,
} from "../../application/ports/loopback-redirect-receiver";
import {
  PREREGISTERED_REDIRECT_PATH,
  PREREGISTERED_REDIRECT_PORT,
} from "../../domain/tools/oauth/preregistered-client";

/** Au-delà, un paramètre du retour est ignoré (un code d'autorisation n'a jamais cette taille). */
const MAX_PARAMETER_LENGTH = 8_192;

const PAGES = {
  done: "Vous pouvez fermer cette fenêtre et retourner dans Open Space.",
  failed:
    "La connexion n'a pas abouti. Vous pouvez fermer cette fenêtre et réessayer dans Open Space.",
} as const;

const page = (message: string): string =>
  `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Open Space</title>` +
  `<body style="font-family:system-ui,sans-serif;margin:3rem"><p>${message}</p></body></html>`;

function parameter(params: URLSearchParams, name: string): string | undefined {
  const value = params.get(name);
  return value !== null && value.length > 0 && value.length <= MAX_PARAMETER_LENGTH
    ? value
    : undefined;
}

class NodeLoopbackRedirect implements LoopbackRedirect {
  private outcome: RedirectOutcome | undefined;
  private settle: ((outcome: RedirectOutcome) => void) | undefined;
  private closing: Promise<void> | undefined;
  private expectedState: string | undefined;

  constructor(
    private readonly server: Server,
    readonly redirectUri: string,
    private readonly path: string,
    private readonly host: string,
  ) {
    server.on("request", (req, res) => this.handle(req, res));
    // Une erreur après `listen` ne doit jamais faire tomber le bridge : l'attente s'achève.
    server.on("error", () => {
      this.outcome ??= { kind: "aborted" };
      this.settle?.(this.outcome);
      void this.close();
    });
  }

  wait(signal: AbortSignal, expectedState: string): Promise<RedirectOutcome> {
    this.expectedState = expectedState;
    return new Promise((resolve) => {
      const done = (outcome: RedirectOutcome) => {
        resolve(outcome);
        void this.close();
      };
      if (this.outcome) return resolve(this.outcome);
      if (signal.aborted) return done({ kind: "aborted" });
      this.settle = resolve;
      signal.addEventListener("abort", () => done({ kind: "aborted" }), { once: true });
    });
  }

  close(): Promise<void> {
    this.closing ??= new Promise((resolve) => {
      this.server.close(() => resolve());
      this.server.closeAllConnections();
    });
    return this.closing;
  }

  /** Comparaison en temps constant du `state` reçu avec celui attendu. */
  private isExpected(state: string | undefined): boolean {
    if (state === undefined || this.expectedState === undefined) return false;
    const received = Buffer.from(state);
    const expected = Buffer.from(this.expectedState);
    return received.length === expected.length && timingSafeEqual(received, expected);
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const reply = (status: number, body: string, extra: Record<string, string> = {}) =>
      res
        .writeHead(status, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
          Connection: "close",
          ...extra,
        })
        .end(body);
    // Liaison DNS : seule la requête adressée à 127.0.0.1:<port> est entendue.
    if (req.headers.host !== this.host) return void reply(400, page("Requête refusée."));
    let url: URL;
    try {
      url = new URL(req.url ?? "/", `http://${this.host}`);
    } catch {
      return void reply(400, page("Requête refusée."));
    }
    if (url.pathname !== this.path) return void reply(404, page("Page introuvable."));
    if (req.method !== "GET") return void reply(405, page("Méthode refusée."), { Allow: "GET" });
    if (this.outcome) return void reply(410, page(PAGES.failed));

    const code = parameter(url.searchParams, "code");
    const state = parameter(url.searchParams, "state");
    // Seul le retour de CETTE connexion consomme l'usage unique : une page web quelconque peut joindre
    // 127.0.0.1, elle ne doit ni fermer l'écoute ni masquer le vrai retour.
    if (!this.isExpected(state)) return void reply(400, page("Requête refusée."));
    const error = parameter(url.searchParams, "error");
    this.outcome = {
      kind: "callback",
      ...(code === undefined ? {} : { code }),
      ...(state === undefined ? {} : { state }),
      ...(error === undefined ? {} : { error }),
    };
    // Usage unique : la page est envoyée, puis le port se ferme. Rien de reçu n'y est repris.
    res.once("finish", () => void this.close());
    reply(200, page(error === undefined && code !== undefined ? PAGES.done : PAGES.failed));
    this.settle?.(this.outcome);
  }
}

/**
 * Serveur de retour OAuth : `node:http` lié à 127.0.0.1 (jamais une autre interface), un seul retour
 * entendu, fermé juste après (ou à l'arrêt). Une page web peut joindre 127.0.0.1 : `state` ne sort donc
 * jamais du bridge. Deux modes :
 *  - `open` (enregistrement automatique) : port éphémère et chemin aléatoire (24 octets) ;
 *  - `openFixed` (client préenregistré, #286) : adresse fixe `PREREGISTERED_REDIRECT_URI` (port et chemin
 *    constants, déclarés par l'utilisateur chez le service) ; le chemin n'est plus secret, `state` et PKCE
 *    `S256` protègent le retour. Port déjà pris : `port_busy`, sans lever.
 */
export class NodeLoopbackRedirectReceiver implements LoopbackRedirectReceiver {
  private readonly fixedPort: number;

  /** `fixedPort` : réglable pour les tests (port libre dynamique) ; par défaut, le port documenté. */
  constructor(options: { fixedPort?: number } = {}) {
    this.fixedPort = options.fixedPort ?? PREREGISTERED_REDIRECT_PORT;
  }

  get fixedRedirectUri(): string {
    return `http://127.0.0.1:${this.fixedPort}${PREREGISTERED_REDIRECT_PATH}`;
  }

  async open(): Promise<LoopbackRedirect> {
    const server = createServer();
    await listen(server, 0);
    const { port } = server.address() as AddressInfo;
    const path = `/callback/${randomBytes(24).toString("base64url")}`;
    return new NodeLoopbackRedirect(
      server,
      `http://127.0.0.1:${port}${path}`,
      path,
      `127.0.0.1:${port}`,
    );
  }

  async openFixed(): Promise<FixedRedirectOpening> {
    const server = createServer();
    try {
      await listen(server, this.fixedPort);
    } catch (err) {
      server.close();
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EADDRINUSE") return { ok: false, reason: "port_busy" };
      // Windows réserve des plages (Hyper-V, WSL) : EACCES, ce n'est pas une panne du bridge.
      if (code === "EACCES") return { ok: false, reason: "port_forbidden" };
      throw err;
    }
    const host = `127.0.0.1:${this.fixedPort}`;
    return {
      ok: true,
      redirect: new NodeLoopbackRedirect(
        server,
        this.fixedRedirectUri,
        PREREGISTERED_REDIRECT_PATH,
        host,
      ),
    };
  }
}

/** Écoute sur 127.0.0.1 uniquement. */
function listen(server: Server, port: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port }, () => {
      server.off("error", reject);
      resolve();
    });
  });
}
