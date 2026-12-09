import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ISOLATION_MATRIX } from "./testing/isolation-matrix";
import { PUBLIC_ROUTES, auditApiRoutes, routeLabel, type RouteSource } from "./testing/route-audit";

// Garde-fou automatique (#123) : TOUTES les routes de `src/app/api` passent par un handler protégé
// (`handle()` : garde d'accès, identité, limitation, entreprise) ET figurent dans la matrice
// d'isolation. Une nouvelle route qui oublie l'un des deux fait échouer ce test.

const API_ROOT = path.resolve(import.meta.dirname, "../../../../app/api");
const HANDLERS = path.resolve(import.meta.dirname, "handlers.ts");

function routeFiles(folder: string): string[] {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return entry.name === "route.ts" ? [full] : [];
  });
}

function realRoutes(): RouteSource[] {
  return routeFiles(API_ROOT).map((file) => ({
    file: path.relative(API_ROOT, file).split(path.sep).join("/"),
    source: fs.readFileSync(file, "utf8"),
  }));
}

const handlersSource = () => fs.readFileSync(HANDLERS, "utf8");

const PROTECTED = `
import { getOrganisationDeps } from "@/features/organisation/interface/http/compose-organisation";
import { listOffices } from "@/features/organisation/interface/http/handlers";

export async function GET(request: Request) {
  return listOffices(request, getOrganisationDeps());
}
`;

const audit = (routes: RouteSource[], overrides: { handlers?: string } = {}) =>
  auditApiRoutes({
    routes,
    handlersSource: overrides.handlers ?? handlersSource(),
    matrix: ISOLATION_MATRIX,
  });

describe("garde-fou des routes : le dépôt actuel", () => {
  it("trouve les routes de l'API (le parcours ne peut pas être vide)", () => {
    expect(realRoutes().length).toBeGreaterThanOrEqual(14);
  });

  it("toutes les routes exportées passent par un handler protégé et figurent dans la matrice", () => {
    expect(audit(realRoutes())).toEqual([]);
  });

  it("la matrice ne contient aucune ligne orpheline (route supprimée ou renommée)", () => {
    const labels = realRoutes().flatMap(({ file, source }) =>
      [
        ...source.matchAll(/export\s+(?:async\s+function|const)\s+(GET|POST|PATCH|PUT|DELETE)\b/g),
      ].map((match) => `${match[1]} ${routeLabel(file)}`),
    );
    const protectedLabels = labels.filter((label) => !(label in PUBLIC_ROUTES));
    expect(ISOLATION_MATRIX.map((entry) => entry.route).sort()).toEqual(
      [...protectedLabels].sort(),
    );
  });

  it("les routes publiques déclarées existent bien (aucune exception périmée)", () => {
    const labels = realRoutes().flatMap(({ file, source }) =>
      [
        ...source.matchAll(/export\s+(?:async\s+function|const)\s+(GET|POST|PATCH|PUT|DELETE)\b/g),
      ].map((match) => `${match[1]} ${routeLabel(file)}`),
    );
    expect(Object.keys(PUBLIC_ROUTES).filter((route) => !labels.includes(route))).toEqual([]);
  });
});

describe("garde-fou des routes : routes publiques déclarées (#155)", () => {
  const PUBLIC = `
import { siteVersionResponse } from "@/features/site-version/interface/http/compose-version";

export async function GET() {
  return siteVersionResponse();
}
`;

  it("accepte GET /api/version qui ne fait que renvoyer l'identifiant du déploiement", () => {
    expect(audit([{ file: "version/route.ts", source: PUBLIC }])).toEqual([]);
  });

  it("refuse une route publique qui fait autre chose que la réponse déclarée", () => {
    const source = `export async function GET() { return Response.json({ secret: 1 }); }`;
    expect(audit([{ file: "version/route.ts", source }])).toEqual([
      expect.stringMatching(/GET \/api\/version.*handler protégé/),
    ]);
  });

  it("accepte `await connection();` avant la réponse", () => {
    const source = PUBLIC.replace("{\n", "{\n  await connection();\n");
    expect(audit([{ file: "version/route.ts", source }])).toEqual([]);
  });

  it("refuse un autre return avant la réponse déclarée", () => {
    const source = PUBLIC.replace(
      "{\n",
      "{\n  if (Math.random()) return Response.json({ secret: 1 });\n",
    );
    expect(audit([{ file: "version/route.ts", source }])).toEqual([
      expect.stringMatching(/GET \/api\/version.*handler protégé/),
    ]);
  });

  it("refuse du code en plus dans le corps", () => {
    const source = PUBLIC.replace("return", "console.log(process.env);\n  return");
    expect(audit([{ file: "version/route.ts", source }])).toEqual([
      expect.stringMatching(/GET \/api\/version.*handler protégé/),
    ]);
  });

  it("refuse une autre méthode sur la route publique", () => {
    const source = `${PUBLIC}\nexport async function POST() { return Response.json({}); }`;
    expect(audit([{ file: "version/route.ts", source }])).toEqual([
      expect.stringMatching(/POST \/api\/version.*handler protégé/),
    ]);
  });
});

describe("garde-fou des routes : téléchargement de l'application de bureau (#82)", () => {
  const DOWNLOAD = `
import { desktopDownloadResponse } from "@/features/bridge-connection/interface/http/compose-desktop-download";

export async function GET(request: Request) {
  return desktopDownloadResponse(request);
}
`;

  it("accepte GET /api/desktop/download qui ne fait que transmettre la requête à la réponse déclarée", () => {
    expect(audit([{ file: "desktop/download/route.ts", source: DOWNLOAD }])).toEqual([]);
  });

  it("refuse un autre argument que la requête", () => {
    const source = DOWNLOAD.replace("(request);", "(request, process.env);");
    expect(audit([{ file: "desktop/download/route.ts", source }])).toEqual([
      expect.stringMatching(/GET \/api\/desktop\/download.*handler protégé/),
    ]);
  });

  it("refuse du code en plus dans le corps", () => {
    const source = DOWNLOAD.replace("return", "console.log(process.env);\n  return");
    expect(audit([{ file: "desktop/download/route.ts", source }])).toEqual([
      expect.stringMatching(/GET \/api\/desktop\/download.*handler protégé/),
    ]);
  });
});

describe("garde-fou des routes : démonstration qu'il détecte les oublis", () => {
  it("accepte une route protégée et présente dans la matrice", () => {
    expect(audit([{ file: "offices/route.ts", source: PROTECTED }])).toEqual([]);
  });

  it("détecte une route qui répond sans passer par un handler (aucune identité vérifiée)", () => {
    const source = `export async function GET() { return Response.json({ secret: 1 }); }`;
    const violations = audit([{ file: "offices/route.ts", source }]);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatch(/GET \/api\/offices.*handler protégé/);
  });

  it("détecte une nouvelle route absente de la matrice d'isolation", () => {
    const violations = audit([{ file: "secrets/route.ts", source: PROTECTED }]);
    expect(violations).toEqual([expect.stringMatching(/GET \/api\/secrets.*matrice d'isolation/)]);
  });

  it("détecte une méthode ajoutée à une route existante sans handler", () => {
    const source = `${PROTECTED}\nexport const PUT = async () => new Response("ok");`;
    const violations = audit([{ file: "offices/route.ts", source }]);
    expect(violations).toEqual([expect.stringMatching(/PUT \/api\/offices.*handler protégé/)]);
  });

  it("détecte HEAD et OPTIONS exportés sans protection", () => {
    const source = `${PROTECTED}\nexport async function HEAD() { return new Response(null); }\nexport async function OPTIONS() { return new Response(null); }`;
    expect(audit([{ file: "offices/route.ts", source }])).toHaveLength(2);
  });

  it("refuse une ré-exportation (non analysable)", () => {
    const source = `export { GET } from "./other";`;
    expect(audit([{ file: "offices/route.ts", source }])).toEqual([
      expect.stringMatching(/ré-export/),
    ]);
  });

  it("détecte un handler qui ne passe pas par handle()", () => {
    const handlers = `export const listOffices = (request: Request) => Response.json({});`;
    const violations = audit([{ file: "offices/route.ts", source: PROTECTED }], { handlers });
    expect(violations).toEqual([expect.stringMatching(/listOffices.*handle\(\)/)]);
  });

  it("détecte un handler inexistant", () => {
    const violations = audit([{ file: "offices/route.ts", source: PROTECTED }], { handlers: "" });
    expect(violations).toEqual([expect.stringMatching(/listOffices.*introuvable/)]);
  });

  it("détecte un handler appelé alors que la matrice en déclare un autre pour cette route", () => {
    const source = PROTECTED.replaceAll("listOffices", "listTasks");
    const violations = audit([{ file: "offices/route.ts", source }]);
    expect(violations).toEqual([
      expect.stringMatching(/listOffices.*listTasks|listTasks.*listOffices/),
    ]);
  });

  it("un chemin dynamique est normalisé en :id", () => {
    expect(routeLabel("offices/[officeId]/route.ts")).toBe("/api/offices/:id");
    expect(routeLabel("tasks/[taskId]/transitions/route.ts")).toBe("/api/tasks/:id/transitions");
    expect(routeLabel("company/route.ts")).toBe("/api/company");
  });
});
