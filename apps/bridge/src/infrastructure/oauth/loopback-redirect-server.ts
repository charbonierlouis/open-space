import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  LoopbackRedirect,
  LoopbackRedirectReceiver,
  RedirectOutcome,
} from "../../application/ports/loopback-redirect-receiver";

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

  wait(signal: AbortSignal): Promise<RedirectOutcome> {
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
 * Serveur de retour OAuth : `node:http` lié à 127.0.0.1 (jamais une autre interface), port éphémère,
 * chemin aléatoire, un seul retour entendu, fermé juste après (ou à l'arrêt). Une page web peut
 * joindre 127.0.0.1 : le chemin aléatoire et `state` ne sortent donc jamais du bridge.
 */
export class NodeLoopbackRedirectReceiver implements LoopbackRedirectReceiver {
  async open(): Promise<LoopbackRedirect> {
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: 0 }, () => {
        server.off("error", reject);
        resolve();
      });
    });
    const { port } = server.address() as AddressInfo;
    const path = `/callback/${randomBytes(24).toString("base64url")}`;
    return new NodeLoopbackRedirect(
      server,
      `http://127.0.0.1:${port}${path}`,
      path,
      `127.0.0.1:${port}`,
    );
  }
}
