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
import type { LoadedCompany } from "../application/load-company";
import type { Result } from "../domain/result";
import { composeCompany } from "./compose-company";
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
  /** La fenêtre d'accueil a été vue : elle ne reviendra pas sur cet appareil. */
  acknowledgeWelcome: () => void;
}

const CompanyContext = createContext<UseCompany | null>(null);

/**
 * Premier appel de l'API au chargement : `GET /api/company` retrouve (ou crée) l'entreprise de la
 * session. L'application (scène, bureaux, agents, tâches) ne se monte qu'ensuite : sans session
 * (401) aucune donnée n'est montrée et la page de connexion s'ouvre.
 */
export function CompanyProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [services] = useState(composeCompany);
  const [state, dispatch] = useReducer(companyReducer, INITIAL_COMPANY_STATE);
  // Une seule lecture par chargement, même si l'effet est rejoué (développement) : une seconde lecture
  // ne verrait plus « created » et l'accueil serait perdu.
  const loading = useRef<Promise<Result<LoadedCompany, CompanyApiFailure>> | null>(null);

  useEffect(() => {
    let current = true;
    loading.current ??= services.load.execute();
    void loading.current.then((result) => {
      if (current) dispatch({ type: "loaded", result });
    });
    return () => {
      current = false;
    };
  }, [services]);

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

  const acknowledgeWelcome = useCallback(() => {
    if (state.status === "ready") services.load.acknowledge(state.company.id);
    dispatch({ type: "welcome-acknowledged" });
  }, [services, state]);

  const value = useMemo(
    () => ({ state, rename, acknowledgeWelcome }),
    [state, rename, acknowledgeWelcome],
  );

  return (
    <CompanyContext value={value}>
      {rendersApp(state) ? (
        children
      ) : (
        <p role="status" className="m-auto text-sm font-semibold text-white/80">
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
