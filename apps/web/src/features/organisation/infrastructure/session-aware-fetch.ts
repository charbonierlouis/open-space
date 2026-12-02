import type { FetchLike } from "./http-company-api";

/**
 * Enveloppe de `fetch` pour tout le client HTTP : un 401 (session expirée) est signalé à un point
 * unique, quelle que soit la route appelée. La réponse est renvoyée intacte : chaque adapter
 * continue de la traduire dans son propre échec.
 */
export function createSessionAwareFetch(
  fetchFn: FetchLike,
  onUnauthenticated: () => void,
): FetchLike {
  return async (url, init) => {
    const response = await fetchFn(url, init);
    if (response.status === 401) onUnauthenticated();
    return response;
  };
}
