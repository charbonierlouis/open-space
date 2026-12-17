import type {
  AgentActivity,
  ConnectorLevels,
  Id,
  SkillLevels,
  StepKind,
  StepVerdict,
} from "@open-space/shared/domain";
import type { SessionSpec } from "./session-spec";
import { DeliverableLedger } from "./deliverable-ledger";
import { missingVerdict, validateStepVerdict } from "./step-verdict";

/** Réponse à l'outil de verdict : accepté, ou refusé avec un message pour l'agent. */
export type VerdictRecording = { accepted: true } | { accepted: false; message: string };

/** Réponse à l'outil de déclaration d'un livrable : accepté, ou refusé avec un message pour l'agent. */
export type DeliverableDeclaration = { accepted: true } | { accepted: false; message: string };

/** Une session créée avec la capacité de la terminer, détenue par le seul `SessionPool`. */
export interface OpenedSession {
  session: AgentSession;
  /** Termine la session. Renvoie `false` si elle l'était déjà (idempotent). */
  end: () => boolean;
}

/**
 * Exécution d'une tâche par un agent. Entité de l'agrégat `SessionPool` : elle n'est créée et ne
 * se termine que par lui (`finished` garantit un seul événement final par tâche).
 */
export class AgentSession {
  private done = false;
  private lastActivity: AgentActivity = "thinking";
  private lastDetail: string | undefined;
  private lastVerdict: StepVerdict | undefined;
  private projectDir: string | undefined;
  /** Droits relevés par « Toujours autoriser » (#207) : valables pour cette session seulement. */
  private levelsOverride: ConnectorLevels | undefined;
  private skillLevelsOverride: SkillLevels | undefined;
  private extraAllowedTools: readonly string[] = [];
  /** Livrables de la tâche (#124) : fichiers créés par `Write` ou déclarés par l'agent. */
  readonly deliverables = new DeliverableLedger();

  private constructor(
    readonly taskId: Id,
    readonly attemptId: Id,
    readonly spec: SessionSpec,
    readonly stepKind: StepKind,
  ) {}

  /** Réservé au pool : crée la session et la capacité de la terminer (aucune méthode publique). */
  static open(
    taskId: Id,
    attemptId: Id,
    spec: SessionSpec,
    stepKind: StepKind = "work",
  ): OpenedSession {
    const session = new AgentSession(taskId, attemptId, spec, stepKind);
    const end = () => {
      if (session.done) return false;
      session.done = true;
      return true;
    };
    return { session, end };
  }

  get agentId(): Id {
    return this.spec.agentId;
  }

  /** Dossier de travail réel (résolu et confiné) de la session ; absent tant qu'il n'est pas fixé. */
  get projectDirectory(): string | undefined {
    return this.projectDir;
  }

  /** Fixe le dossier de travail réel, une seule fois (à l'affectation de la tâche). */
  useProjectDirectory(directory: string): void {
    this.projectDir ??= directory;
  }

  /** Outils exécutés sans demande : ceux de l'agent, plus ceux relevés pendant la session. */
  get allowedTools(): readonly string[] {
    return this.extraAllowedTools.length === 0
      ? this.spec.allowedTools
      : [...new Set([...this.spec.allowedTools, ...this.extraAllowedTools])];
  }

  /** Niveaux par connecteur en vigueur : ceux de l'agent, avec les connecteurs relevés. */
  get connectorLevels(): ConnectorLevels | undefined {
    return this.levelsOverride ?? this.spec.connectorLevels;
  }

  /**
   * Passe un connecteur en `auto` pour le reste de la session (« Toujours autoriser », #207). Sans
   * niveaux d'origine (ancienne règle), crée `{ [id]: "auto" }` : les autres connecteurs suivent
   * alors la règle par défaut des niveaux, non plus l'ancienne règle de `toolApproval`.
   */
  raiseConnector(connectorId: Id): void {
    this.levelsOverride = { ...this.connectorLevels, [connectorId]: "auto" };
  }

  /** Niveaux par skill en vigueur (#209) : ceux de l'agent, avec les skills relevées. */
  get skillLevels(): SkillLevels | undefined {
    return this.skillLevelsOverride ?? this.spec.skillLevels;
  }

  /** Passe une skill en `auto` pour le reste de la session (« Toujours autoriser », #209). */
  raiseSkill(skill: string): void {
    this.skillLevelsOverride = { ...this.skillLevels, [skill]: "auto" };
  }

  /** Ajoute des outils exécutés sans demande pour le reste de la session (« Toujours autoriser »). */
  allowWithoutAsking(tools: readonly string[]): void {
    this.extraAllowedTools = [...new Set([...this.extraAllowedTools, ...tools])];
  }

  /** Dernière activité de la session (`thinking` au démarrage). */
  get activity(): AgentActivity {
    return this.lastActivity;
  }

  /** Détail de la dernière activité, intégral (la coupe de transport relève de l'adapter). */
  get activityDetail(): string | undefined {
    return this.lastDetail;
  }

  /** Retient la dernière activité annoncée ; un changement sans détail efface l'ancien. */
  noteActivity(activity: AgentActivity, detail?: string): void {
    this.lastActivity = activity;
    this.lastDetail = detail;
  }

  /**
   * Enregistre un verdict soumis par l'agent (entrée non fiable). Le dernier verdict VALIDE est
   * gardé : une entrée invalide ne remplace jamais un verdict valide. Refusé hors étape `check` ou
   * une fois la session terminée.
   */
  recordVerdict(raw: unknown): VerdictRecording {
    if (this.stepKind !== "check") {
      return { accepted: false, message: "Cette étape n'attend aucun verdict." };
    }
    if (this.done) {
      return {
        accepted: false,
        message: "La session est terminée : le verdict n'est plus pris en compte.",
      };
    }
    const validation = validateStepVerdict(raw);
    if (!validation.ok) return { accepted: false, message: validation.message };
    this.lastVerdict = validation.verdict;
    return { accepted: true };
  }

  /**
   * Verdict de fin d'une étape réussie : celui de l'agent, ou KO « manquant » pour un contrôle qui
   * n'en a pas rendu ; `undefined` pour une étape de travail (jamais de verdict).
   */
  finalVerdict(): StepVerdict | undefined {
    if (this.stepKind !== "check") return undefined;
    return this.lastVerdict ?? missingVerdict();
  }

  get finished(): boolean {
    return this.done;
  }
}
