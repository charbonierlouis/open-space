import { createSessionAwareFetch } from "../infrastructure/session-aware-fetch";
import { sessionLossSignal } from "./session-loss";

/**
 * `fetch` (même origine) de tout le client HTTP de l'application : un 401, sur n'importe quelle
 * route, prévient `sessionLossSignal` (reprise de session centralisée dans `CompanyProvider`).
 */
export const browserFetch = createSessionAwareFetch(
  (url, init) => fetch(url, init),
  () => sessionLossSignal.notify(),
);
