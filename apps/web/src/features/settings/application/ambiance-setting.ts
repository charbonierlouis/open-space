import { ambianceEnabled, type AmbianceAvailability } from "../domain/ambiance-animations";

/** Port : le choix de l'utilisateur, mémorisé dans ce navigateur (`true` par défaut). */
export interface AmbiancePreference {
  read(): boolean;
  write(enabled: boolean): void;
}

/** Port : la préférence « moins de mouvement » du système, suivie en direct. */
export interface SystemMotion {
  prefersReduced(): boolean;
  /** Renvoie l'arrêt de la surveillance. */
  watch(onChange: (reduced: boolean) => void): () => void;
}

export interface AmbianceSettingState extends AmbianceAvailability {
  /** Le choix mémorisé, affiché tel quel même quand le système impose l'arrêt. */
  readonly userChoice: boolean;
}

/** Rendu serveur et hydratation : rien n'est lu, donc rien ne bouge. */
export const INITIAL_AMBIANCE_STATE: AmbianceSettingState = {
  userChoice: true,
  enabled: false,
  lockedBySystem: false,
};

/**
 * Réglage « Animations d'ambiance » (#245) : combine le choix mémorisé et la préférence du système, et
 * prévient ses abonnés (contrat d'un store externe : même référence tant que rien ne change).
 */
export class AmbianceSetting {
  private state = INITIAL_AMBIANCE_STATE;
  private userChoice = true;
  private systemReducedMotion = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly preference: AmbiancePreference,
    private readonly system: SystemMotion,
  ) {}

  getState(): AmbianceSettingState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Lit le choix et suit le système ; à appeler après l'hydratation. Renvoie l'arrêt. */
  start(): () => void {
    this.userChoice = this.preference.read();
    this.systemReducedMotion = this.system.prefersReduced();
    this.publish();
    return this.system.watch((reduced) => {
      this.systemReducedMotion = reduced;
      this.publish();
    });
  }

  /** Choix de l'utilisateur : appliqué et mémorisé tout de suite ; ignoré si le système impose l'arrêt. */
  choose(enabled: boolean): void {
    if (this.systemReducedMotion) return;
    this.userChoice = enabled;
    this.preference.write(enabled);
    this.publish();
  }

  private publish(): void {
    const { userChoice, systemReducedMotion } = this;
    const next = { userChoice, ...ambianceEnabled({ userChoice, systemReducedMotion }) };
    const { state } = this;
    if (
      next.userChoice === state.userChoice &&
      next.enabled === state.enabled &&
      next.lockedBySystem === state.lockedBySystem
    ) {
      return;
    }
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
