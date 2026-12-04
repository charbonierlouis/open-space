import {
  MAX_DELIVERABLE_TITLE_LENGTH,
  MAX_DELIVERABLES_PER_TASK,
  type DeliverableOrigin,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";
import { fileNameOf } from "../workspace/project-file-path";

/** Livrable d'une tâche : métadonnées seulement (le contenu reste sur l'ordinateur). */
export interface Deliverable {
  /** Chemin relatif au dossier de travail (déjà validé, `/`, NFC). */
  path: string;
  /** Titre neutralisé, jamais vide, au plus `MAX_DELIVERABLE_TITLE_LENGTH` caractères. */
  title: string;
  /** Taille mesurée à la fin de la tâche. */
  bytes: number;
  origin: DeliverableOrigin;
}

/** Livrables retenus à la fin d'une tâche, et indication qu'il y en avait davantage. */
export interface DeliverableReportResult {
  deliverables: Deliverable[];
  truncated: boolean;
}

/** Nombre maximal de chemins suivis pendant la tâche (borne la mémoire). */
const MAX_TRACKED = 100;

interface Candidate {
  origin: DeliverableOrigin;
  title: string;
}

/** Neutralise puis coupe à la limite (en `String.length`) sans scinder une paire de substitution. */
function cleanTitle(text: string): string {
  let result = "";
  for (const char of neutralizeControlCharacters(text).trim()) {
    if (result.length + char.length > MAX_DELIVERABLE_TITLE_LENGTH) break;
    result += char;
  }
  return result;
}

/**
 * Registre des livrables d'une session (porté par `AgentSession`). Les chemins sont déjà validés par
 * l'appelant. Un chemin n'apparaît qu'une fois : `declared` (déclaré par l'agent) l'emporte sur
 * `created` (fichier créé par `Write`) et la dernière déclaration fixe le titre.
 */
export class DeliverableLedger {
  private readonly candidates = new Map<string, Candidate>();
  /** Écritures en cours : `tool_use` d'un `Write` dont la cible n'existait pas, sans résultat. */
  private readonly pendingWrites = new Map<string, string>();
  private overflowed = false;

  /** Un fichier est apparu pendant la tâche (sans effet s'il est déjà connu). */
  noteCreated(path: string): void {
    if (this.candidates.has(path)) return;
    this.add(path, { origin: "created", title: this.titleFor(path, undefined) });
  }

  /** L'agent met en avant ce fichier : prioritaire, et son titre remplace le précédent. */
  declare(path: string, title?: string): void {
    this.add(path, { origin: "declared", title: this.titleFor(path, title) });
  }

  /** Un `Write` vise un fichier absent : il comptera si son résultat n'est pas une erreur. */
  watchWrite(toolUseId: string, path: string): void {
    this.pendingWrites.set(toolUseId, path);
  }

  /** Résultat du `Write` suivi (sans effet pour un appel inconnu ; réglé une seule fois). */
  settleWrite(toolUseId: string, isError: boolean): void {
    const path = this.pendingWrites.get(toolUseId);
    if (path === undefined) return;
    this.pendingWrites.delete(toolUseId);
    if (!isError) this.noteCreated(path);
  }

  /**
   * Livrables de fin de tâche : les `declared` d'abord, puis les `created`, chacun dans l'ordre de
   * son apparition. `measure` renvoie la taille d'un fichier, ou `null` s'il ne doit pas être
   * retenu (disparu, sensible, hors projet) ; au plus `MAX_DELIVERABLES_PER_TASK` sont gardés.
   */
  report(measure: (path: string) => number | null): DeliverableReportResult {
    const entries = [...this.candidates.entries()];
    const ordered = [
      ...entries.filter(([, c]) => c.origin === "declared"),
      ...entries.filter(([, c]) => c.origin === "created"),
    ];
    const deliverables: Deliverable[] = [];
    let truncated = this.overflowed;
    for (const [path, { origin, title }] of ordered) {
      const bytes = measure(path);
      if (bytes === null) continue;
      if (deliverables.length >= MAX_DELIVERABLES_PER_TASK) {
        truncated = true;
        break;
      }
      deliverables.push({ path, title, bytes, origin });
    }
    return { deliverables, truncated };
  }

  private titleFor(path: string, title: string | undefined): string {
    return cleanTitle(title ?? "") || cleanTitle(fileNameOf(path)) || "livrable";
  }

  private add(path: string, candidate: Candidate): void {
    const known = this.candidates.get(path);
    if (known === undefined && this.candidates.size >= MAX_TRACKED) {
      this.overflowed = true;
      return;
    }
    // `Map.set` d'une clé existante garde sa place : l'ordre d'apparition est conservé.
    this.candidates.set(path, candidate);
  }
}
