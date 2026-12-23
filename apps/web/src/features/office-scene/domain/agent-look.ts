/** Accessoire porté par un agent (#8) : le repère le plus rapide, après la tenue, pour le reconnaître. */
export type Accessory = "none" | "glasses" | "cap" | "headset";

export const ACCESSORIES: readonly Accessory[] = ["none", "glasses", "cap", "headset"];

/** Teints de peau proposés (du plus clair au plus foncé). */
export const SKIN_TONES: readonly string[] = [
  "#f7d9bd",
  "#f2c9a0",
  "#e0ac82",
  "#c68a5e",
  "#8d5a3b",
];

/** Hachage déterministe d'un texte (même algorithme que les cheveux) : stable d'un rendu à l'autre. */
export function stableHash(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash;
}

/** Accessoire d'un agent, dérivé de son identifiant (le sel le rend indépendant des cheveux et du teint). */
export function accessoryFor(agentId: string): Accessory {
  return ACCESSORIES[stableHash(`${agentId}#accessory`) % ACCESSORIES.length]!;
}

/** Teint d'un agent, dérivé de son identifiant. */
export function skinToneFor(agentId: string): string {
  return SKIN_TONES[stableHash(`${agentId}#skin`) % SKIN_TONES.length]!;
}

/** Silhouette des cheveux (maquette, #391) : avec la tenue, ce qui distingue deux agents de loin. */
export type HairStyle = "short" | "curly" | "bun" | "long";

export const HAIR_STYLES: readonly HairStyle[] = ["short", "curly", "bun", "long"];

/** Coiffure d'un agent, dérivée de son identifiant. */
export function hairStyleFor(agentId: string): HairStyle {
  return HAIR_STYLES[stableHash(`${agentId}#hair`) % HAIR_STYLES.length]!;
}
