import { createPairing, isValidPort, parsePairingInput } from "../domain/pairing";
import type { BridgeConnection } from "./bridge-connection";
import type { BridgeEndpoint, PairingStore } from "./ports";

/** Connexion demandée : le port retenu, et le token si la saisie en était un (pas pour un code). */
export interface ConnectionRequest {
  port: number;
  token: string | null;
}

/**
 * Cas d'usage : se connecter au bridge avec un code d'appairage court ou un token, et mémoriser ce
 * qui doit l'être. Le port est enregistré tout de suite ; le token, immédiatement s'il est saisi,
 * sinon à sa réception (`paired`). Le code, à usage unique, n'est jamais stocké.
 */
export class ConnectToBridge {
  /** Dernier code échangé contre un token : à usage unique, il ne repart plus (le token le remplace). */
  private consumed: { code: string; token: string } | null = null;

  constructor(
    private readonly connection: BridgeConnection,
    private readonly store: PairingStore,
    private readonly endpoint: BridgeEndpoint,
  ) {}

  /**
   * Se connecte avec un token déjà connu (enregistré ou saisi), sans l'interpréter comme un code.
   * `null` (token vide ou trop long, port invalide) sans rien faire.
   */
  withToken(token: string, port: number): ConnectionRequest | null {
    const pairing = createPairing(token, port);
    if (!pairing) return null;
    this.connection.stop();
    this.store.save(pairing);
    this.connection.start(this.endpoint.urlFor(pairing.port), pairing.token);
    return { port: pairing.port, token: pairing.token };
  }

  /**
   * Renvoie la connexion retenue, ou `null` (saisie vide ou trop longue, port invalide) sans rien
   * faire. `onTokenIssued` est appelé avec le token émis après un appairage par code.
   */
  execute(
    input: string,
    port: number,
    onTokenIssued?: (token: string) => void,
  ): ConnectionRequest | null {
    const parsed = parsePairingInput(input);
    if (!parsed) return null;
    if (parsed.kind === "token") return this.withToken(parsed.token, port);
    // Code déjà consommé (saisie restée dans le champ) : on se relie avec son token, on ne renvoie
    // jamais le code (chaque envoi compterait un échec côté bridge).
    if (this.consumed?.code === parsed.code) return this.withToken(this.consumed.token, port);
    if (!isValidPort(port)) return null;
    this.connection.stop();
    this.store.savePort(port);
    this.connection.start(this.endpoint.urlFor(port), parsed, {
      onTokenIssued: (token) => {
        // Le port courant fait foi : l'utilisateur a pu en changer pendant l'appairage.
        const pairing = createPairing(token, this.store.load().port ?? port);
        if (!pairing) return;
        this.store.save(pairing);
        this.consumed = { code: parsed.code, token: pairing.token };
        onTokenIssued?.(pairing.token);
      },
    });
    return { port, token: null };
  }
}
