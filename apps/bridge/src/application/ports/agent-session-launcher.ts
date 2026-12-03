import type { StepKind } from "@open-space/shared/domain";
import type { VerdictRecording } from "../../domain/sessions/agent-session";
import type { PermissionVerdict } from "../../domain/permissions/permission-request";
import type { ToolDecision } from "../../domain/permissions/tool-guard";
import type { SessionMessage } from "../../domain/sessions/session-message";
import type { SessionSpec } from "../../domain/sessions/session-spec";

/** Appel d'outil soumis à la garde ou à l'utilisateur. */
export interface ToolCall {
  tool: string;
  input: unknown;
}

/** Appel d'outil à soumettre à l'utilisateur. */
export interface PermissionAsk {
  tool: string;
  /** Entrée intégrale de l'outil. */
  input: Record<string, unknown>;
  toolUseId: string;
  /** Raison donnée par le moteur d'agent, si présente. */
  decisionReason?: string;
}

/** Ce que le cœur décide pendant l'exécution d'une session. */
export interface SessionCallbacks {
  /** Garde : voit TOUS les appels d'outils (confinement, interdits, auto-approbation). */
  guard(call: ToolCall): Promise<ToolDecision>;
  /** Demande à l'utilisateur ; ne jamais auto-approuver. `signal` : annulation par le moteur. */
  askPermission(ask: PermissionAsk, signal: AbortSignal): Promise<PermissionVerdict>;
  /**
   * Outil de verdict (étape `check`) : entrée NON fiable de l'agent, validée par le domaine. Le
   * dernier verdict valide est gardé ; un refus porte un message à renvoyer à l'agent.
   */
  recordVerdict(input: unknown): VerdictRecording;
}

export interface LaunchRequest {
  spec: SessionSpec;
  prompt: string;
  /** Sorte d'étape : seul un contrôle (`check`) dispose de l'outil de verdict. */
  stepKind: StepKind;
  /** Dossier de travail réel (déjà résolu et confiné à la racine). */
  cwd: string;
}

/**
 * Démarre une session d'agent et en relaie les messages. Le flux se termine après le résultat
 * final (ou une erreur, sous forme de `SessionFailed`) ; le consommateur peut le quitter plus tôt
 * (la session est alors fermée). `signal` interrompt la session.
 */
export interface AgentSessionLauncher {
  launch(
    request: LaunchRequest,
    callbacks: SessionCallbacks,
    signal: AbortSignal,
  ): AsyncIterable<SessionMessage>;
}
