import {
  MAX_TOOL_NAME_LENGTH,
  TOOL_CONTROL_CHARACTERS,
  TOOL_PROBE_OUTCOMES,
  type ToolProbeOutcome,
} from "@open-space/shared/domain";
import type { ProbeAnswer, ToolProbeBridge } from "../application/tool-probe-bridge";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

/** Délai d'attente de `tools.probed` : au-delà, l'issue est « timeout » (le bridge sonde en quelques secondes). */
export const PROBE_TIMEOUT_MS = 20_000;

const transportOf = (value: unknown): "http" | "sse" | undefined =>
  value === "http" || value === "sse" ? value : undefined;

const isOutcome = (value: unknown): value is ToolProbeOutcome =>
  typeof value === "string" && (TOOL_PROBE_OUTCOMES as readonly string[]).includes(value);

/** Nom annoncé par le serveur (valeur non fiable) : 1 à `MAX_TOOL_NAME_LENGTH` caractères sans contrôle, sinon retiré. */
const serverNameOf = (value: unknown): string | undefined =>
  typeof value === "string" &&
  value.length >= 1 &&
  value.length <= MAX_TOOL_NAME_LENGTH &&
  !TOOL_CONTROL_CHARACTERS.test(value)
    ? value
    : undefined;

/** `tools.probed` → réponse, champ par champ ; `null` si le message est inexploitable (il est ignoré). */
function toAnswer(m: ChannelMessage): ProbeAnswer | null {
  const { outcome } = m;
  if (!isOutcome(outcome)) return null;
  const transport = transportOf(m.transport);
  switch (outcome) {
    case "open": {
      if (transport === undefined) return null;
      const serverName = serverNameOf(m.serverName);
      return { outcome, transport, ...(serverName !== undefined && { serverName }) };
    }
    case "oauth":
    case "key_required":
      return { outcome, ...(transport !== undefined && { transport }) };
    default:
      return { outcome };
  }
}

export interface BridgeToolProbeOptions {
  readonly timeoutMs?: number;
  /** Identifiant de demande (`[A-Za-z0-9_-]{1,64}`) ; aléatoire par défaut. */
  readonly newRequestId?: () => string;
}

/**
 * Couche anti-corruption : la détection d'un serveur MCP, vue à travers le canal vers le bridge
 * (`tools.probe` → `tools.probed`). Une demande en vol à la fois par appel ; la réponse est reconnue à
 * son `requestId`, un message rejoué est ignoré. Ne rejette jamais : « non relié » et « délai
 * dépassé » sont des issues. Le bridge ne relaie aucun contenu du serveur sondé.
 */
export class BridgeToolProbe implements ToolProbeBridge {
  private readonly timeoutMs: number;
  private readonly newRequestId: () => string;

  constructor(
    private readonly channel: ChannelLike,
    options: BridgeToolProbeOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
    this.newRequestId = options.newRequestId ?? (() => globalThis.crypto.randomUUID());
  }

  /**
   * Plusieurs sondes peuvent être en vol (la page n'en lance qu'une à la fois, le bridge limite le
   * reste) : chacune se clôt seule (réponse, lien perdu ou délai) et retire son écoute ; une réponse
   * tardive d'un écran fermé est sans effet.
   */
  probe(url: string): Promise<ProbeAnswer> {
    const requestId = this.newRequestId();
    return new Promise<ProbeAnswer>((resolve) => {
      let unsubscribe: () => void = () => undefined;
      // Le délai court dès l'envoi ; `settle` ne s'exécute jamais avant sa création.
      const timer = setTimeout(() => settle({ outcome: "timeout" }), this.timeoutMs);
      const settle = (answer: ProbeAnswer) => {
        clearTimeout(timer);
        unsubscribe();
        resolve(answer);
      };
      unsubscribe = this.channel.subscribe((signal) => {
        if (signal.type === "unlinked") return settle({ outcome: "not_linked" });
        // Un message rejoué est ancien : jamais la réponse à cette demande.
        if (signal.replayed || signal.message.requestId !== requestId) return;
        if (signal.message.type === "error") return settle({ outcome: "failed" });
        if (signal.message.type !== "tools.probed") return;
        const answer = toAnswer(signal.message);
        if (answer) settle(answer);
      });
      if (!this.channel.post({ type: "tools.probe", requestId, url })) {
        settle({ outcome: "not_linked" });
      }
    });
  }
}
