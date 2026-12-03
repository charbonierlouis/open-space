import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TOOL_FIELDS } from "../../domain/tool";
import {
  agentFixture,
  assignmentFixture,
  officeFixture,
  toolFixture,
} from "../../../../testing/organisation-fixtures";
import { agentDto, assignmentDto, officeDto, toolDto } from "./dto";
import { companyTemplateApplySchema, toolAccessSchema, toolCreateSchema } from "./schemas";

// Aucun champ secret dans l'API (#116) : les schémas de requête (zod) sont stricts et n'ont aucun nom
// de secret ; les DTO de réponse non plus. (Le schéma Drizzle : `db/schema-secrets.test.ts`.)

/** Mots d'un nom de champ : `apiKey` → `api`, `key`, `apikey` ; `api_key` de même. */
function words(name: string): string[] {
  const parts = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[\s_-]+/);
  return [...parts, parts.join("")];
}

const SECRET_WORDS = new Set([
  "token",
  "tokens",
  "secret",
  "secrets",
  "password",
  "passwd",
  "pwd",
  "apikey",
  "key",
  "keys",
  "header",
  "headers",
  "env",
  "environment",
  "credential",
  "credentials",
  "bearer",
  "authorization",
  "auth",
  "cookie",
]);

const secretWordsIn = (name: string) => words(name).filter((word) => SECRET_WORDS.has(word));

/** Tous les noms de champ d'un schéma JSON, et chaque objet qui déclare des champs doit être fermé. */
function inspectJsonSchema(node: unknown, path = "$"): { names: string[]; open: string[] } {
  const result = { names: [] as string[], open: [] as string[] };
  if (Array.isArray(node)) {
    node.forEach((child, index) => {
      const inner = inspectJsonSchema(child, `${path}[${index}]`);
      result.names.push(...inner.names);
      result.open.push(...inner.open);
    });
  } else if (node !== null && typeof node === "object") {
    const record = node as Record<string, unknown>;
    const properties = record.properties;
    if (properties !== null && typeof properties === "object") {
      result.names.push(...Object.keys(properties));
      if (record.additionalProperties !== false) result.open.push(path);
    }
    for (const [key, child] of Object.entries(record)) {
      const inner = inspectJsonSchema(child, `${path}.${key}`);
      result.names.push(...inner.names);
      result.open.push(...inner.open);
    }
  }
  return result;
}

/** Clés de tous les objets d'une valeur JSON (récursif). */
function jsonKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(jsonKeys);
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) => [key, ...jsonKeys(child)]);
  }
  return [];
}

describe("schémas de requête : stricts, sans nom de secret", () => {
  const schemas = {
    toolCreateSchema,
    toolAccessSchema,
    companyTemplateApplySchema,
  };

  it.each(Object.entries(schemas))(
    "%s : aucun champ de secret, tous les objets fermés",
    (_n, schema) => {
      const { names, open } = inspectJsonSchema(z.toJSONSchema(schema, { io: "input" }));
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((name) => secretWordsIn(name).length > 0)).toEqual([]);
      expect(open).toEqual([]);
    },
  );

  it("la création d'un outil n'accepte que les champs d'un outil", () => {
    const { names } = inspectJsonSchema(z.toJSONSchema(toolCreateSchema, { io: "input" }));
    expect([...new Set(names)].sort()).toEqual([...TOOL_FIELDS].sort());
  });

  it("le schéma d'accès n'a que `mode` et `toolIds` ; le modèle d'entreprise ajoute `tools`", () => {
    const access = inspectJsonSchema(z.toJSONSchema(toolAccessSchema, { io: "input" }));
    expect([...new Set(access.names)].sort()).toEqual(["mode", "toolIds"]);
    const template = inspectJsonSchema(z.toJSONSchema(companyTemplateApplySchema, { io: "input" }));
    expect(template.names).toContain("tools");
  });

  it.each(["token", "apiKey", "api_key", "secret", "password", "headers", "env", "authorization"])(
    "refuse la clé « %s » à la création d'un outil",
    (key) => {
      const parsed = toolCreateSchema.safeParse({
        kind: "connector",
        name: "X",
        transport: "http",
        url: "https://x.example.com",
        [key]: "valeur",
      });
      expect(parsed.success).toBe(false);
    },
  );

  it("refuse une clé en trop dans un outil du modèle d'entreprise", () => {
    const parsed = companyTemplateApplySchema.safeParse({
      templateId: "content",
      projects: {},
      tools: [{ kind: "browser", name: "Navigateur", token: "x" }],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("DTO de réponse : aucun nom de secret", () => {
  const stdio = toolFixture({
    id: "gh",
    transport: "stdio",
    url: undefined,
    command: "npx server",
  });
  const plugin = { id: "p", kind: "plugin" as const, name: "P", path: "plugins/p" };
  const explicit = { mode: "explicit" as const, toolIds: ["gh", "p"] };

  it("outil : uniquement les champs d'un outil", () => {
    for (const tool of [toolFixture(), stdio, plugin]) {
      expect(jsonKeys(toolDto(tool)).every((key) => TOOL_FIELDS.includes(key as never))).toBe(true);
    }
  });

  it("outil : ne recopie jamais un champ inconnu de l'entité", () => {
    const tainted = { ...toolFixture(), token: "ghp_x", env: { A: "b" } } as never;
    expect(JSON.stringify(toolDto(tainted))).not.toMatch(/ghp_x|env/);
  });

  it("bureau, agent et affectation : aucun nom de secret", () => {
    const keys = [
      ...jsonKeys(officeDto(officeFixture({ toolAccess: explicit }))),
      ...jsonKeys(agentDto(agentFixture({ toolAccess: explicit }))),
      ...jsonKeys(
        assignmentDto(assignmentFixture("t1", { tools: [toolFixture(), stdio, plugin] })),
      ),
    ];
    expect(keys.filter((key) => secretWordsIn(key).length > 0)).toEqual([]);
  });
});
