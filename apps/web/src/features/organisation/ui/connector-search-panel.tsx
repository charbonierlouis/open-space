"use client";

import { useEffect, useId, useReducer, useState } from "react";
import type { ConnectorSearchApi } from "../application/connector-search-api";
import type { ConnectorSuggestion } from "../domain/connector-registry";
import {
  EMPTY_SEARCH_STATE,
  SEARCH_MAX_LENGTH,
  connectorSearchReducer,
  connectorSearchView,
  normalizeSearchQuery,
} from "./connector-search-view";
import { Field, input, secondary } from "./tool-form-parts";
import { useDebounced } from "./use-debounced";

/** Pause après la dernière frappe avant d'interroger le registre. */
const SEARCH_DELAY_MS = 400;

/**
 * « Chercher un connecteur » (#195) : un champ, puis les connecteurs du registre officiel MCP
 * (nom, description, mention « non vérifié par Open Space »). Le texte du registre est rendu comme
 * du texte, jamais comme du HTML ni comme un lien. « Préremplir » est délégué au formulaire d'ajout (#290).
 */
export function ConnectorSearchPanel({
  api,
  disabled,
  onChoose,
}: {
  api: ConnectorSearchApi;
  disabled: boolean;
  onChoose: (suggestion: ConnectorSuggestion) => void;
}) {
  const uid = useId();
  const [raw, setRaw] = useState("");
  const [state, dispatch] = useReducer(connectorSearchReducer, EMPTY_SEARCH_STATE);
  const settled = useDebounced(raw, SEARCH_DELAY_MS);
  const view = connectorSearchView(state);

  useEffect(() => {
    const query = normalizeSearchQuery(settled);
    if (query === null) return dispatch({ type: "cleared" });
    dispatch({ type: "searching", query });
    void api.search(query).then((outcome) => dispatch({ type: "answered", query, outcome }));
  }, [settled, api]);

  return (
    <section aria-label="Chercher un connecteur" className="flex flex-col gap-3">
      <Field id={`${uid}-search`} text="Chercher un connecteur">
        {(props) => (
          <input
            {...props}
            type="search"
            autoComplete="off"
            maxLength={SEARCH_MAX_LENGTH}
            placeholder="Nom d'un service (Notion, Linear…)"
            value={raw}
            onChange={(event) => setRaw(event.target.value)}
            // Entrée ne valide pas le formulaire d'adresse : elle n'est pas une recherche à envoyer.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            className={input}
          />
        )}
      </Field>
      <p
        role="status"
        className={view.statusText ? "text-sm font-semibold text-[#3F3E4A]" : "sr-only"}
      >
        {view.statusText}
      </p>
      {view.items.length > 0 && (
        <ul aria-label="Connecteurs trouvés" className="flex flex-col gap-2">
          {view.items.map((item) => (
            <li
              key={item.key}
              className="flex flex-col gap-1 rounded-xl border border-[#D4D4DE] bg-white p-3"
            >
              <h5 className="text-sm font-bold break-words">{item.name}</h5>
              <p className="text-sm break-words text-[#3F3E4A]">{item.description}</p>
              <p className="text-sm text-[#5B5A66]">
                {item.kindLabel} · {item.notice}
              </p>
              {item.hint && <p className="text-sm text-[#5B5A66]">{item.hint}</p>}
              {item.action && (
                <div>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChoose(item.suggestion)}
                    className={secondary}
                  >
                    {item.action.label}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
