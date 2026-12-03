/** Laisse s'exécuter les promesses en attente (sans minuterie : utilisable dans application). */
export async function flush(rounds = 60): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}
