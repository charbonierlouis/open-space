/**
 * Nom de connecteur que le terminal de connexion peut porter sans risque : lettres, chiffres, espace,
 * point, tiret bas et tiret, sans commencer par un tiret (ce serait une option de la CLI). Aucun
 * guillemet, `$`, accent grave ni barre oblique inverse : le nom est repris dans la ligne que le
 * terminal exécute (`claude mcp login <nom>`), et il vient de la configuration de l'utilisateur.
 */
export function isTerminalSafeConnectorName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(name);
}
