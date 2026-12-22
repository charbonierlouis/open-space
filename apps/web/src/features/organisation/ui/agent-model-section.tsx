"use client";

import { useId, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { isCeoAgent } from "../domain/ceo";
import type { Agent } from "../domain/agent";
import { modelChoiceOf, type ModelChoice } from "../domain/model-choice";
import { useModelAvailability } from "./model-availability-context";
import { ModelChoiceGroup } from "./model-choice-group";
import {
  MODEL_EFFECT_NOTE,
  describeModelChangeFailure,
  modelBadgeLabel,
  modelChangedMessage,
} from "./model-choice-view";
import { useOrganisation } from "./organisation-provider";

/**
 * Section « Modèle Claude » de la fiche d'un agent : son modèle en badge, et « Modifier le modèle » qui
 * ouvre le choix (Par défaut, Haiku, Sonnet, Opus). Le changement prend effet à la prochaine tâche : une
 * tâche en cours garde son modèle. Le CEO (agent système) n'est pas modifiable. Indépendante de
 * « Enregistrer » : le changement part tout de suite, avec son propre retour.
 */
export function AgentModelSection({ agent }: { agent: Agent }) {
  const { changeAgentModel } = useOrganisation();
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<ModelChoice | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Les modèles accessibles ne se demandent qu'à l'ouverture du choix.
  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-3">
      <h3 id={`${uid}-title`} className="text-sm font-bold">
        Modèle Claude
      </h3>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span className="rounded-full bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent">
          {modelBadgeLabel(agent.model)}
        </span>
        {isCeoAgent(agent) && <span>Le modèle du CEO n&apos;est pas modifiable.</span>}
      </p>
      {!isCeoAgent(agent) && !editing && (
        <div>
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              setChoice(null);
              setError(null);
              setDone(null);
            }}
            className={`min-h-11 rounded-xl border border-line-strong bg-surface2 px-4 py-2 text-sm font-bold text-ink hover:bg-line ${FOCUS_RING}`}
          >
            Modifier le modèle
          </button>
        </div>
      )}
      {editing && (
        <ModelEditor
          agent={agent}
          pending={pending}
          choice={choice}
          error={error}
          onChoice={setChoice}
          onCancel={() => {
            setEditing(false);
            setError(null);
          }}
          onSave={async (picked) => {
            setPending(true);
            setError(null);
            const result = await changeAgentModel(agent.id, picked);
            setPending(false);
            if (result.ok) {
              setEditing(false);
              setDone(modelChangedMessage(agent.name, picked));
            } else {
              setError(describeModelChangeFailure(result.error, agent.name));
            }
          }}
        />
      )}
      <p role="status" className={done ? "text-sm font-medium text-success" : "sr-only"}>
        {done}
      </p>
    </section>
  );
}

/** Le choix ouvert : monté seulement en modification, il demande alors les modèles accessibles. */
function ModelEditor({
  agent,
  pending,
  choice,
  error,
  onChoice,
  onCancel,
  onSave,
}: {
  agent: Agent;
  pending: boolean;
  choice: ModelChoice | null;
  error: string | null;
  onChoice: (choice: ModelChoice) => void;
  onCancel: () => void;
  onSave: (choice: ModelChoice) => Promise<void>;
}) {
  const uid = useId();
  const availability = useModelAvailability();
  const current = modelChoiceOf(agent.model);
  const shown = choice ?? current;
  const unchanged = choice === null || choice === current;
  return (
    <div className="flex flex-col gap-3">
      <ModelChoiceGroup
        legend={`Modèle Claude de ${agent.name}`}
        value={shown}
        recommended={null}
        availability={availability}
        onChange={onChoice}
        disabled={pending}
        describedBy={`${uid}-effect`}
      />
      <p id={`${uid}-effect`} className="text-sm text-muted">
        {MODEL_EFFECT_NOTE}
      </p>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || unchanged}
          onClick={() => choice !== null && void onSave(choice)}
          className={`min-h-11 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          {pending ? "Enregistrement…" : "Enregistrer le modèle"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onCancel}
          className={`min-h-11 rounded-xl border border-line-strong bg-surface2 px-4 py-2 text-sm font-bold hover:bg-line disabled:opacity-50 ${FOCUS_RING}`}
        >
          Annuler
        </button>
      </div>
    </div>
  );
}
