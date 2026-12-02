import type { CompanyApiFailure } from "../application/company-api";
import type { LoadedCompany } from "../application/load-company";
import type { RedirectMarker } from "../application/ports";
import type { Result } from "../domain/result";

/** Issue du chargement de l'entreprise, une fois la reprise de session tentée. */
export type RecoveredLoad =
  | { readonly kind: "done"; readonly result: Result<LoadedCompany, CompanyApiFailure> }
  | { readonly kind: "redirect" }
  | { readonly kind: "session-invalid" };

/** Délai avant l'unique nouvel essai : le jeton Clerk peut ne pas être prêt au premier appel. */
export const RETRY_DELAY_MS = 1_000;

interface Options {
  /** Vrai quand la connexion passe par Clerk (une session peut être active malgré le 401). */
  readonly clerk: boolean;
  readonly marker: RedirectMarker;
  readonly wait: (ms: number) => Promise<void>;
}

/**
 * Charge l'entreprise en évitant la boucle « 401 → /connexion → déjà connecté → / → 401 » :
 * avec Clerk, un 401 est réessayé UNE fois ; s'il persiste, on redirige vers la connexion une
 * seule fois (marqueur) ; si le marqueur est déjà là, la session est déclarée invalide (message
 * et déconnexion) au lieu de rediriger de nouveau. Sans Clerk, un 401 redirige directement.
 */
export async function loadWithSessionRecovery(
  load: () => Promise<Result<LoadedCompany, CompanyApiFailure>>,
  { clerk, marker, wait }: Options,
): Promise<RecoveredLoad> {
  let result = await load();
  if (!isUnauthenticated(result)) return succeeded(result, marker);
  if (!clerk) return { kind: "redirect" };

  await wait(RETRY_DELAY_MS);
  result = await load();
  if (!isUnauthenticated(result)) return succeeded(result, marker);

  if (marker.has()) return { kind: "session-invalid" };
  marker.set();
  return { kind: "redirect" };
}

function isUnauthenticated(result: Result<LoadedCompany, CompanyApiFailure>): boolean {
  return !result.ok && result.error.kind === "unauthenticated";
}

function succeeded(
  result: Result<LoadedCompany, CompanyApiFailure>,
  marker: RedirectMarker,
): RecoveredLoad {
  if (result.ok) marker.clear();
  return { kind: "done", result };
}
