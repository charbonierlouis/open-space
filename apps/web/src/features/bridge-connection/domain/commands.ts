/** Ce que le cœur web demande au bridge ; l'adapter de transport la traduit en `AppCommand`. */
export type BridgeCommand =
  /** S'authentifier auprès du bridge avec le token d'appairage (poignée de main). */
  { type: "Authenticate"; token: string };
