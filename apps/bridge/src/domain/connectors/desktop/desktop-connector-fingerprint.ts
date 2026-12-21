import type { DesktopDeclaration } from "./parse-desktop-config";

/** Empreinte cryptographique (port `Hasher` de l'application, redéclaré ici pour garder le domaine pur). */
interface Sha256 {
  sha256Hex(text: string): string;
}

const sorted = (record: Record<string, string>): [string, string][] =>
  Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * Empreinte de la configuration COMPLÈTE d'un serveur de Claude Desktop, secrets compris : si
 * quoi que ce soit change (commande, arguments, variables, adresse, en-têtes), elle change. Elle ne
 * dépend pas de l'ordre des clés. Elle ne contient pas la configuration (sens unique).
 */
export function desktopConnectorFingerprint(
  declaration: DesktopDeclaration,
  hasher: Sha256,
): string {
  return hasher.sha256Hex(
    JSON.stringify([
      declaration.name,
      declaration.transport,
      declaration.command ?? null,
      declaration.args ?? null,
      sorted(declaration.env),
      declaration.url ?? null,
      sorted(declaration.headers),
    ]),
  );
}
