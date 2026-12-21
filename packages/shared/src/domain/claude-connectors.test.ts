/**
 * Connecteurs Claude Code (#290, protocole v27) : vocabulaire, bornes et règles du shared kernel
 * appliquées à l'identique par le bridge (validation des commandes, droit de lancer
 * `claude mcp login`) et par le site (validation des événements, bouton « Se connecter »).
 */
import { describe, expect, it } from "vitest";
import {
  CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS,
  CONNECTOR_TRUST_PROTOCOL_VERSION,
  CLAUDE_CONNECTOR_ADD_FAILURE_REASONS,
  CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REQUEST_ID_PATTERN,
  CLAUDE_CONNECTOR_SCOPES,
  CLAUDE_CONNECTOR_STATUSES,
  CLAUDE_CONNECTOR_TRANSPORTS,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  MAX_CLAUDE_CONNECTORS,
  MAX_CLAUDE_CONNECTOR_NAME_LENGTH,
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  canLogInClaudeConnector,
  isClaudeConnectorName,
  type ClaudeConnector,
} from "./index";

describe("version du protocole (#290)", () => {
  it("v27 : rupture assumée, le minimum monte à la nouvelle version", () => {
    expect(CLAUDE_CONNECTORS_PROTOCOL_VERSION).toBe(27);
    expect(MIN_PROTOCOL_VERSION).toBe(27);
    // La v26 n'existe pas sur `main` : réservée par la branche d'épopée #223, jamais publiée.
    expect(CLAUDE_CONNECTORS_PROTOCOL_VERSION).toBe(CLAUDE_LOGIN_PROTOCOL_VERSION + 2);
  });

  it("v28 (#297) : ajout pur, le minimum reste 27", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(28);
    expect(CONNECTOR_TRUST_PROTOCOL_VERSION).toBe(28);
    expect(MIN_PROTOCOL_VERSION).toBe(27);
  });
});

describe("raisons d'échec de connector.trust (#297)", () => {
  it("not_found, consent_refused, not_allowed, et failed pour un disque en échec", () => {
    expect(CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS).toEqual([
      "not_found",
      "consent_refused",
      "not_allowed",
      "failed",
    ]);
  });
});

describe("vocabulaire des connecteurs Claude Code (#290, D1)", () => {
  it("portées listées : utilisateur, claude.ai, gérée", () => {
    expect(CLAUDE_CONNECTOR_SCOPES).toEqual(["user", "claudeai", "managed"]);
  });

  it("états normalisés (`needs-auth` du SDK devient `needs_auth`)", () => {
    expect(CLAUDE_CONNECTOR_STATUSES).toEqual([
      "connected",
      "needs_auth",
      "failed",
      "pending",
      "disabled",
    ]);
  });

  it("transports : commande locale, HTTP, SSE, connecteur du compte claude.ai", () => {
    expect(CLAUDE_CONNECTOR_TRANSPORTS).toEqual(["stdio", "http", "sse", "claudeai"]);
  });

  it("raisons d'échec énumérées pour l'ajout, la connexion et le retrait", () => {
    expect([...CLAUDE_CONNECTOR_ADD_FAILURE_REASONS].sort()).toEqual(
      [
        "invalid_connector",
        "declined",
        "no_local_approval",
        "already_exists",
        "binary_not_found",
        "timeout",
        "failed",
      ].sort(),
    );
    expect([...CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS].sort()).toEqual(
      ["unknown_connector", "not_loginable", "binary_not_found", "no_terminal", "failed"].sort(),
    );
    expect([...CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS].sort()).toEqual(
      [
        "unknown_connector",
        "not_removable",
        "declined",
        "no_local_approval",
        "binary_not_found",
        "timeout",
        "failed",
      ].sort(),
    );
  });

  it("bornes décidées sur l'issue", () => {
    expect(MAX_CLAUDE_CONNECTORS).toBe(100);
    expect(MAX_CLAUDE_CONNECTOR_NAME_LENGTH).toBe(100);
    expect(MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH).toBe(100);
    expect(CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test("r-1_A")).toBe(true);
    expect(CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test("")).toBe(false);
    expect(CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test("a".repeat(65))).toBe(false);
    expect(CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test("r 1")).toBe(false);
  });
});

describe("isClaudeConnectorName (#290)", () => {
  it("accepte les noms de Claude Code, y compris ceux de claude.ai (espaces, points)", () => {
    for (const name of ["figma", "claude.ai Figma", "my_server", "GitHub-2", "a"]) {
      expect(isClaudeConnectorName(name)).toBe(true);
    }
    expect(isClaudeConnectorName("a".repeat(MAX_CLAUDE_CONNECTOR_NAME_LENGTH))).toBe(true);
  });

  it("refuse une valeur non textuelle, vide ou trop longue", () => {
    for (const value of [undefined, null, 1, {}, [], ""]) {
      expect(isClaudeConnectorName(value)).toBe(false);
    }
    expect(isClaudeConnectorName("a".repeat(MAX_CLAUDE_CONNECTOR_NAME_LENGTH + 1))).toBe(false);
  });

  it("refuse les caractères de contrôle et de direction", () => {
    for (const name of [
      "fig\nma",
      "fig\tma",
      "fig\u0000ma",
      "fig\u007fma",
      "fig\u0085ma",
      "fig\u202ema",
      "fig\u2066ma",
      "fig\u200fma",
      "fig\u061cma",
    ]) {
      expect(isClaudeConnectorName(name)).toBe(false);
    }
  });

  it("refuse les espaces en tête ou en fin (deux noms visuellement identiques)", () => {
    for (const name of [" figma", "figma ", " "]) {
      expect(isClaudeConnectorName(name)).toBe(false);
    }
  });
});

describe("canLogInClaudeConnector (#290, D6)", () => {
  const remote = (
    status: ClaudeConnector["status"],
    transport: ClaudeConnector["transport"],
  ): Pick<ClaudeConnector, "status" | "transport"> => ({ status, transport });

  it("authentification requise sur un connecteur distant ou claude.ai : permis", () => {
    for (const transport of ["http", "sse", "claudeai"] as const) {
      expect(canLogInClaudeConnector(remote("needs_auth", transport))).toBe(true);
    }
  });

  it("échec d'un connecteur HTTP ou SSE : permis (jeton expiré, connexion à refaire)", () => {
    expect(canLogInClaudeConnector(remote("failed", "http"))).toBe(true);
    expect(canLogInClaudeConnector(remote("failed", "sse"))).toBe(true);
  });

  it("jamais pour une commande locale, ni pour un échec claude.ai", () => {
    expect(canLogInClaudeConnector(remote("needs_auth", "stdio"))).toBe(false);
    expect(canLogInClaudeConnector(remote("failed", "stdio"))).toBe(false);
    expect(canLogInClaudeConnector(remote("failed", "claudeai"))).toBe(false);
  });

  it("jamais pour un connecteur connecté, en attente ou désactivé", () => {
    for (const status of ["connected", "pending", "disabled"] as const) {
      for (const transport of CLAUDE_CONNECTOR_TRANSPORTS) {
        expect(canLogInClaudeConnector(remote(status, transport))).toBe(false);
      }
    }
  });
});
