import type { IsolationMatrixEntry } from "./isolation-matrix";

/** Méthodes qu'une route peut exporter : toutes doivent être protégées. */
const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE", "HEAD", "OPTIONS"] as const;
const HANDLERS_MODULE = "@/features/organisation/interface/http/handlers";

/**
 * Routes volontairement publiques (aucune identité, aucune donnée d'entreprise), avec l'unique
 * fonction qu'elles peuvent appeler : `return <fonction>()`. Toute autre route doit passer par un
 * handler protégé. `GET /api/version` n'expose que l'identifiant de déploiement (#155), déjà visible
 * dans la page (`data-dpl-id`). `GET /api/desktop/download?os=…` redirige vers un
 * installeur de la Release publique (#82) : elle reçoit la requête, et rien d'autre.
 */
export const PUBLIC_ROUTES: Readonly<Record<string, string>> = {
  "GET /api/version": "siteVersionResponse",
  "GET /api/desktop/download": "desktopDownloadResponse",
};

export interface RouteSource {
  /** Chemin relatif à `src/app/api`, séparateurs `/` (ex. `offices/[officeId]/route.ts`). */
  readonly file: string;
  readonly source: string;
}

export interface RouteAuditInput {
  readonly routes: readonly RouteSource[];
  /** Code source de `handlers.ts`. */
  readonly handlersSource: string;
  readonly matrix: readonly IsolationMatrixEntry[];
}

/** `offices/[officeId]/route.ts` → `/api/offices/:id`. */
export function routeLabel(file: string): string {
  const segments = file
    .replace(/\/?route\.ts$/, "")
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => (/^\[.+\]$/.test(segment) ? ":id" : segment));
  return ["/api", ...segments].join("/");
}

/**
 * Audit statique des routes (#123) : liste les violations (vide = tout est protégé). Une route est
 * conforme si chaque méthode exportée (1) ne fait que `return handler(request, getOrganisationDeps(), …)`
 * avec un handler importé de `handlers.ts` qui passe par `handle()` (garde, identité, limitation,
 * entreprise), et (2) figure dans la matrice d'isolation avec CE handler.
 */
export function auditApiRoutes(input: RouteAuditInput): string[] {
  return input.routes.flatMap((route) => auditRoute(route, input));
}

function auditRoute({ file, source }: RouteSource, input: RouteAuditInput): string[] {
  if (/export\s*(?:\*|\{[^}]*\})\s*from/.test(source)) {
    return [`${file} : ré-export non analysable (écrire la méthode dans route.ts)`];
  }
  const violations: string[] = [];
  for (const method of METHODS) {
    const body = methodBody(source, method);
    if (body === null) continue;
    const label = `${method} ${routeLabel(file)}`;
    const publicResponse = PUBLIC_ROUTES[label];
    if (publicResponse && isOnlyPublicResponse(body, publicResponse)) continue;
    const handler = calledHandler(body, source);
    if (handler === null) {
      violations.push(
        `${label} : n'appelle pas un handler protégé (return <handler>(request, getOrganisationDeps(), …))`,
      );
      continue;
    }
    const problem = handlerProblem(handler, input.handlersSource);
    if (problem) {
      violations.push(`${label} : ${problem}`);
      continue;
    }
    const entry = input.matrix.find((candidate) => candidate.route === label);
    if (!entry) {
      violations.push(`${label} : absente de la matrice d'isolation (testing/isolation-matrix.ts)`);
    } else if (entry.handler !== handler) {
      violations.push(
        `${label} : appelle ${handler} mais la matrice d'isolation déclare ${entry.handler}`,
      );
    }
  }
  return violations;
}

/** Corps de `export [async] function METHOD(…) { … }` ou de `export const METHOD = … ;`, sinon `null`. */
function methodBody(source: string, method: string): string | null {
  const declaration = new RegExp(
    `export\\s+(?:async\\s+function\\s+${method}\\b|const\\s+${method}\\b|function\\s+${method}\\b)`,
  ).exec(source);
  if (!declaration) return null;
  const rest = source.slice(declaration.index + declaration[0].length);
  const open = rest.indexOf("{");
  const next = new RegExp(`\\nexport\\s`).exec(rest);
  const end = next ? next.index : rest.length;
  // Sans accolade avant la prochaine exportation : corps en expression (`= async () => expr;`).
  if (open === -1 || open > end) return rest.slice(0, end);
  let depth = 0;
  for (let index = open; index < rest.length; index += 1) {
    if (rest[index] === "{") depth += 1;
    if (rest[index] === "}") {
      depth -= 1;
      if (depth === 0) return rest.slice(open, index + 1);
    }
  }
  return rest.slice(open);
}

/**
 * Le corps se réduit à `await connection();` (facultatif) puis `return <fonction>();` (ou `<fonction>(request)`) : rien
 * d'autre (ni autre return, ni code en plus) ne peut s'y glisser.
 */
function isOnlyPublicResponse(body: string, fn: string): boolean {
  const inner = body.trim().replace(/^\{/, "").replace(/\}$/, "");
  const statements = inner
    .split(";")
    .map((statement) => statement.replace(/\/\/[^\n]*/g, "").trim())
    .filter((statement) => statement !== "");
  const [first, second, ...rest] = statements;
  const expectedReturn = new RegExp(`^return\\s+${fn}\\(\\s*(?:request\\s*)?\\)$`);
  if (rest.length > 0 || first === undefined) return false;
  if (second === undefined) return expectedReturn.test(first);
  return /^await\s+connection\(\s*\)$/.test(first) && expectedReturn.test(second);
}

/** Handler appelé par `return handler(request, getOrganisationDeps()…)`, importé de `handlers.ts`. */
function calledHandler(body: string, source: string): string | null {
  const call = /return\s+(\w+)\(\s*request\s*,\s*getOrganisationDeps\(\)/.exec(body);
  if (!call) return null;
  const name = call[1] as string;
  const imports = [
    ...source.matchAll(
      new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${escapeRegExp(HANDLERS_MODULE)}"`, "g"),
    ),
  ];
  const imported = imports.some((match) =>
    (match[1] as string).split(",").some((item) => item.trim() === name),
  );
  return imported ? name : null;
}

function handlerProblem(name: string, handlersSource: string): string | null {
  const declaration = new RegExp(
    `export\\s+(?:const|async\\s+function|function)\\s+${name}\\b`,
  ).exec(handlersSource);
  if (!declaration) return `handler ${name} introuvable dans handlers.ts`;
  const rest = handlersSource.slice(declaration.index + declaration[0].length);
  const next = /\nexport\s/.exec(rest);
  const text = next ? rest.slice(0, next.index) : rest;
  return /\bhandle\(\s*request\s*,\s*deps\b/.test(text)
    ? null
    : `le handler ${name} ne passe pas par handle()`;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
