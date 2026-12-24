"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CompanyApiFailure, CompanyView } from "../application/company-api";
import { err, type Result } from "../domain/result";
import { composeCompany } from "./compose-company";
import { loadWithSessionRecovery } from "./session-recovery";
import {
  backgroundRecoveryAction,
  createSessionLossHandler,
  isSessionRestored,
  sessionLossSignal,
  sessionRestoredSignal,
} from "./session-loss";
import {
  companyReducer,
  INITIAL_COMPANY_STATE,
  rendersApp,
  type CompanyState,
} from "./company-state";

/** Page où revenir quand la session a disparu (401). */
const SIGN_IN_URL = "/connexion";

export interface UseCompany {
  readonly state: CompanyState;
  /** Renomme l'entreprise ; le nom affiché suit le succès. */
  rename: (name: string) => Promise<Result<CompanyView, CompanyApiFailure>>;
  /** Règle « Laisser le CEO confier directement » ; le réglage affiché suit le succès. */
  setCeoAutoAssign: (enabled: boolean) => Promise<Result<CompanyView, CompanyApiFailure>>;
  /** Nombre d'agents au travail en même temps (#411) ; la valeur affichée suit le succès. */
  setAgentLimit: (limit: number) => Promise<Result<CompanyView, CompanyApiFailure>>;
  /** La fenêtre d'accueil a été vue : elle ne reviendra pas sur cet appareil. */
  acknowledgeWelcome: () => void;
}

const CompanyContext = createContext<UseCompany | null>(null);

/**
 * Premier appel de l'API au chargement : `GET /api/company` retrouve (ou crée) l'entreprise de la
 * session. L'application (scène, bureaux, agents, tâches) ne se monte qu'ensuite : sans session
 * (401) aucune donnée n'est montrée et la page de connexion s'ouvre.
 */
export function CompanyProvider({
  children,
  clerk = false,
  renderInvalidSession,
}: {
  children: ReactNode;
  /** Vrai quand la connexion passe par Clerk : un 401 est réessayé une fois (voir `loadWithSessionRecovery`). */
  clerk?: boolean;
  /** Action proposée quand la session est invalide (déconnexion) ; `reset` efface le marqueur anti-boucle. */
  renderInvalidSession?: (reset: () => void) => ReactNode;
}) {
  const router = useRouter();
  const [services] = useState(composeCompany);
  const [state, dispatch] = useReducer(companyReducer, INITIAL_COMPANY_STATE);
  // Une seule lecture par chargement, même si l'effet est rejoué (développement) : une seconde lecture
  // ne verrait plus « created » et l'accueil serait perdu.
  const loading = useRef<ReturnType<typeof loadWithSessionRecovery> | null>(null);

  useEffect(() => {
    let current = true;
    loading.current ??= loadWithSessionRecovery(() => services.load.execute(), {
      clerk,
      marker: services.marker,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    void loading.current.then((recovered) => {
      if (!current) return;
      if (recovered.kind === "done") dispatch({ type: "loaded", result: recovered.result });
      else if (recovered.kind === "redirect") {
        dispatch({ type: "loaded", result: err({ kind: "unauthenticated" }) });
      } else dispatch({ type: "session-invalid" });
    });
    return () => {
      current = false;
    };
  }, [services, clerk]);

  // Un 401 sur une autre route (bureaux, agents, tâches…) alors que l'application est affichée :
  // même parcours de reprise que le chargement (nouvel essai, marqueur anti-boucle).
  const status = useRef(state.status);
  useEffect(() => {
    status.current = state.status;
  }, [state.status]);
  useEffect(() => {
    const handle = createSessionLossHandler(async () => {
      if (status.current !== "ready") return;
      const recovered = await loadWithSessionRecovery(() => services.load.execute(), {
        clerk,
        marker: services.marker,
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      });
      const action = backgroundRecoveryAction(recovered);
      if (action) dispatch(action);
      else if (isSessionRestored(recovered)) sessionRestoredSignal.notify();
    });
    return sessionLossSignal.subscribe(handle);
  }, [services, clerk]);

  useEffect(() => {
    if (state.status === "signed-out") router.replace(SIGN_IN_URL);
  }, [state.status, router]);

  const rename = useCallback(
    async (name: string) => {
      const result = await services.rename.execute(name);
      if (result.ok) dispatch({ type: "renamed", company: result.value });
      else if (result.error.kind === "unauthenticated") router.replace(SIGN_IN_URL);
      return result;
    },
    [services, router],
  );

  const setCeoAutoAssign = useCallback(
    async (enabled: boolean) => {
      const result = await services.setCeoAutoAssign.execute(enabled);
      if (result.ok) dispatch({ type: "updated", company: result.value });
      else if (result.error.kind === "unauthenticated") router.replace(SIGN_IN_URL);
      return result;
    },
    [services, router],
  );

  const setAgentLimit = useCallback(
    async (limit: number) => {
      const result = await services.setAgentLimit.execute(limit);
      if (result.ok) dispatch({ type: "updated", company: result.value });
      else if (result.error.kind === "unauthenticated") router.replace(SIGN_IN_URL);
      return result;
    },
    [services, router],
  );

  const acknowledgeWelcome = useCallback(() => {
    if (state.status === "ready") services.load.acknowledge(state.company.id);
    dispatch({ type: "welcome-acknowledged" });
  }, [services, state]);

  const value = useMemo(
    () => ({ state, rename, setCeoAutoAssign, setAgentLimit, acknowledgeWelcome }),
    [state, rename, setCeoAutoAssign, setAgentLimit, acknowledgeWelcome],
  );

  return (
    <CompanyContext value={value}>
      {rendersApp(state) ? (
        children
      ) : state.status === "session-invalid" ? (
        <div role="alert" className="m-auto flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-ink/90">
            Session invalide — se déconnecter pour vous reconnecter.
          </p>
          {renderInvalidSession?.(() => services.marker.clear())}
        </div>
      ) : (
        <p role="status" className="m-auto text-sm font-semibold text-ink/80">
          {state.status === "signed-out"
            ? "Retour à la connexion…"
            : "Chargement de votre entreprise…"}
        </p>
      )}
    </CompanyContext>
  );
}

export function useCompany(): UseCompany {
  const company = useContext(CompanyContext);
  if (!company) throw new Error("useCompany doit être utilisé sous <CompanyProvider>.");
  return company;
}
