import { describe, expect, it } from "vitest";
import { WebLocksExchangeLock, type LockRequester } from "./web-locks-exchange-lock";

/** Un `navigator.locks` minimal : `ifAvailable` rend `null` quand le nom est tenu ; sinon tient jusqu'à la fin du callback. */
function fakeLocks(): LockRequester & { held: Set<string> } {
  const held = new Set<string>();
  return {
    held,
    request: async (name, _options, callback) => {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

describe("WebLocksExchangeLock : un seul onglet envoie le message resté sans réponse", () => {
  it("accorde le verrou d'une conversation à un seul demandeur, jusqu'à ce qu'il le rende", async () => {
    const locks = fakeLocks();
    const lock = new WebLocksExchangeLock(locks);
    const release = await lock.tryAcquire("conv-1");
    expect(release).not.toBeNull();
    expect(await lock.tryAcquire("conv-1")).toBeNull();
    release!();
    await Promise.resolve();
    await Promise.resolve();
    const again = await lock.tryAcquire("conv-1");
    expect(again).not.toBeNull();
  });

  it("des conversations différentes ne se bloquent pas", async () => {
    const lock = new WebLocksExchangeLock(fakeLocks());
    expect(await lock.tryAcquire("conv-1")).not.toBeNull();
    expect(await lock.tryAcquire("conv-2")).not.toBeNull();
  });

  it("sans API de verrous (vieux navigateur), le verrou est toujours accordé", async () => {
    const lock = new WebLocksExchangeLock(undefined);
    expect(await lock.tryAcquire("conv-1")).not.toBeNull();
    expect(await lock.tryAcquire("conv-1")).not.toBeNull();
  });

  it("rendre deux fois le verrou est sans effet", async () => {
    const locks = fakeLocks();
    const lock = new WebLocksExchangeLock(locks);
    const release = await lock.tryAcquire("conv-1");
    release!();
    release!();
    await Promise.resolve();
    await Promise.resolve();
    expect(locks.held.size).toBe(0);
  });
});
