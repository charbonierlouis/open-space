/** Durée de vie d'un code d'appairage : 10 minutes. */
export const PAIRING_CODE_TTL_MS = 10 * 60_000;
/** Durée de vie d'un code de lien (#80) : 2 minutes, contrôlée à l'échange (pas de minuterie). */
export const LINK_CODE_TTL_MS = 2 * 60_000;
/** Échecs (toutes connexions confondues) qui brûlent le code en cours. */
export const MAX_PAIRING_CODE_FAILURES = 5;
/** Premier verrouillage après un code brûlé : 1 minute. */
export const PAIRING_LOCKOUT_BASE_MS = 60_000;
/** Plafond du verrouillage : 60 minutes. */
export const PAIRING_LOCKOUT_MAX_MS = 60 * 60_000;

/** Code d'appairage émis (objet-valeur) : forme canonique (sans tiret) et instant d'expiration. */
export interface IssuedPairingCode {
  code: string;
  expiresAt: number;
}

/**
 * Verdict d'un échange de code : `paired` (code affiché consommé : il tourne),
 * `paired_with_link_code` (code de lien consommé : le code affiché reste valable), ou le motif de refus.
 */
export type PairingCodeVerdict =
  | "paired"
  | "paired_with_link_code"
  | "invalid_code"
  | "too_many_attempts";

/**
 * Guichet d'appairage (agrégat) : détient le code affiché et, à la demande de la coque, un code de
 * lien (#80), compte les échecs (compteur commun), brûle les codes et verrouille. Invariant : au plus
 * un code affiché et un code de lien valables à la fois. Pur : l'horloge est passée en paramètre.
 *
 * Les échecs sont comptés globalement et survivent à l'expiration du code (seuls un code brûlé ou un
 * succès les remettent à zéro) : attendre le renouvellement ne donne pas d'essais en plus, soit au
 * pire `MAX_PAIRING_CODE_FAILURES` essais par verrouillage.
 */
export class PairingDesk {
  private current: IssuedPairingCode | null = null;
  private linkCode: IssuedPairingCode | null = null;
  private failures = 0;
  private lockoutEnd: number | null = null;
  /** Codes brûlés à la suite, sans appairage réussi entre-temps. */
  private burnedInARow = 0;

  /** Fin du verrouillage en cours, ou `null` si le guichet est ouvert. */
  lockedUntil(now: number): number | null {
    return this.lockoutEnd !== null && now < this.lockoutEnd ? this.lockoutEnd : null;
  }

  /** Émet `code` (remplace le précédent), sauf pendant un verrouillage. */
  issue(code: string, now: number): IssuedPairingCode | { lockedUntil: number } {
    const lockedUntil = this.lockedUntil(now);
    if (lockedUntil !== null) return { lockedUntil };
    this.current = { code, expiresAt: now + PAIRING_CODE_TTL_MS };
    return this.current;
  }

  /**
   * Émet un code de lien (remplace le précédent), sauf pendant un verrouillage. Il n'est ni affiché
   * ni journalisé : l'appelant le transmet seulement à la coque.
   */
  issueLinkCode(code: string, now: number): IssuedPairingCode | { lockedUntil: number } {
    const lockedUntil = this.lockedUntil(now);
    if (lockedUntil !== null) return { lockedUntil };
    this.linkCode = { code, expiresAt: now + LINK_CODE_TTL_MS };
    return this.linkCode;
  }

  /**
   * Tente d'échanger un code. `matches` compare le code attendu (en temps constant) à celui reçu ;
   * il n'est pas appelé pour un emplacement sans code valable, mais l'est pour les deux codes
   * valables sans court-circuit (temps constant). Un code exact est consommé (celui de lien sans
   * toucher au code affiché) ; un code périmé est refusé comme un code erroné. Le dernier échec permis brûle le code et ouvre le
   * verrouillage (il est lui-même un `invalid_code`).
   */
  redeem(matches: (expected: string) => boolean, now: number): PairingCodeVerdict {
    if (this.lockedUntil(now) !== null) return "too_many_attempts";
    const current = this.current !== null && now < this.current.expiresAt ? this.current : null;
    const link = this.linkCode !== null && now < this.linkCode.expiresAt ? this.linkCode : null;
    const displayedMatches = current !== null && matches(current.code);
    const linkMatches = link !== null && matches(link.code);
    if (displayedMatches || linkMatches) {
      if (displayedMatches) this.current = null;
      else this.linkCode = null;
      this.failures = 0;
      this.burnedInARow = 0;
      return displayedMatches ? "paired" : "paired_with_link_code";
    }
    this.failures++;
    if (this.failures >= MAX_PAIRING_CODE_FAILURES) this.burn(now);
    return "invalid_code";
  }

  private burn(now: number): void {
    this.current = null;
    this.linkCode = null;
    this.failures = 0;
    this.burnedInARow++;
    const duration = Math.min(
      PAIRING_LOCKOUT_BASE_MS * 2 ** (this.burnedInARow - 1),
      PAIRING_LOCKOUT_MAX_MS,
    );
    this.lockoutEnd = now + duration;
  }
}
