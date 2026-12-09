/**
 * Cache à comptage de références : une ressource par clé, partagée entre tous ceux qui la demandent
 * (`acquire`), libérée au dernier `release`. Sert aux textures d'étiquettes : vingt agents qui font la
 * même chose partagent un seul canvas, une seule texture, un seul matériau.
 */
export interface RefCache<K, V> {
  acquire(key: K): V;
  /** Sans effet si la clé n'est pas retenue. */
  release(key: K): void;
  size(): number;
}

export function createRefCache<K, V>(
  create: (key: K) => V,
  dispose: (value: V) => void,
): RefCache<K, V> {
  const entries = new Map<K, { value: V; refs: number }>();
  return {
    acquire(key) {
      const known = entries.get(key);
      if (known) {
        known.refs += 1;
        return known.value;
      }
      const value = create(key);
      entries.set(key, { value, refs: 1 });
      return value;
    },
    release(key) {
      const known = entries.get(key);
      if (!known) return;
      known.refs -= 1;
      if (known.refs > 0) return;
      entries.delete(key);
      dispose(known.value);
    },
    size: () => entries.size,
  };
}
