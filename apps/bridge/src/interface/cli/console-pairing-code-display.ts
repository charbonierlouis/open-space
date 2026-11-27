import type { PairingCodeDisplay } from "../../application/ports/pairing-code-display";
import type { IssuedPairingCode } from "../../domain/connection/pairing-desk";

export interface ConsolePairingCodeDisplayOptions {
  /** Écrit une ligne dans le terminal. */
  print: (line: string) => void;
  /** Instant courant (ms), pour exprimer le verrouillage en minutes. */
  now: () => number;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** Affichage du code d'appairage dans le terminal (jamais dans le journal d'événements). */
export class ConsolePairingCodeDisplay implements PairingCodeDisplay {
  private first = true;

  constructor(private readonly options: ConsolePairingCodeDisplayOptions) {}

  show({ code, expiresAt }: IssuedPairingCode): void {
    const readable = `${code.slice(0, 3)}-${code.slice(3)}`;
    if (this.first) {
      this.first = false;
      this.options.print("Code d'appairage (à saisir dans l'app, valable 10 min, usage unique) :");
      this.options.print(`  ${readable}`);
      return;
    }
    const at = new Date(expiresAt);
    this.options.print(
      `Nouveau code d'appairage : ${readable} (valable jusqu'à ${pad(at.getHours())}:${pad(at.getMinutes())})`,
    );
  }

  showLocked(until: number): void {
    const minutes = Math.max(1, Math.ceil((until - this.options.now()) / 60_000));
    this.options.print(`Trop d'essais de code : nouveau code dans ${minutes} min.`);
  }
}
