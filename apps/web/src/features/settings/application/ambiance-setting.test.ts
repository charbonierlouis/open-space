import { describe, expect, it, vi } from "vitest";
import { AmbianceSetting, type AmbiancePreference, type SystemMotion } from "./ambiance-setting";

function setup({ saved = true, reduced = false } = {}) {
  let stored = saved;
  let listener: ((value: boolean) => void) | null = null;
  const preference: AmbiancePreference = {
    read: () => stored,
    write: (value) => void (stored = value),
  };
  const system: SystemMotion = {
    prefersReduced: () => reduced,
    watch: (onChange) => {
      listener = onChange;
      return () => void (listener = null);
    },
  };
  return {
    setting: new AmbianceSetting(preference, system),
    stored: () => stored,
    system: (value: boolean) => listener?.(value),
    watched: () => listener !== null,
  };
}

describe("AmbianceSetting : état partagé du réglage (#245)", () => {
  it("avant le démarrage (rendu serveur) : rien n'est lu, aucune animation", () => {
    expect(setup({ saved: true }).setting.getState()).toEqual({
      userChoice: true,
      enabled: false,
      lockedBySystem: false,
    });
  });

  it("au démarrage : le choix mémorisé s'applique et les abonnés sont prévenus", () => {
    const { setting } = setup({ saved: false });
    const seen = vi.fn();
    setting.subscribe(seen);
    setting.start();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(setting.getState()).toEqual({
      userChoice: false,
      enabled: false,
      lockedBySystem: false,
    });
  });

  it("un changement s'applique tout de suite et est mémorisé", () => {
    const { setting, stored } = setup();
    setting.start();
    expect(setting.getState().enabled).toBe(true);
    setting.choose(false);
    expect(setting.getState().enabled).toBe(false);
    expect(stored()).toBe(false);
  });

  it("« moins de mouvement » demandé en direct : désactivé et verrouillé, sans effacer le choix", () => {
    const { setting, stored, system } = setup({ saved: true });
    setting.start();
    system(true);
    expect(setting.getState()).toEqual({ userChoice: true, enabled: false, lockedBySystem: true });
    expect(stored()).toBe(true);
    system(false);
    expect(setting.getState().enabled).toBe(true);
  });

  it("verrouillé par le système : un choix n'est pas pris en compte", () => {
    const { setting, stored } = setup({ saved: true, reduced: true });
    setting.start();
    setting.choose(false);
    expect(stored()).toBe(true);
    expect(setting.getState().userChoice).toBe(true);
  });

  it("même référence tant que rien ne change ; l'arrêt retire la surveillance et l'abonné", () => {
    const { setting, watched, system } = setup();
    const stop = setting.start();
    const state = setting.getState();
    setting.choose(true);
    expect(setting.getState()).toBe(state);
    const seen = vi.fn();
    setting.subscribe(seen)();
    system(true);
    expect(seen).not.toHaveBeenCalled();
    stop();
    expect(watched()).toBe(false);
  });
});
