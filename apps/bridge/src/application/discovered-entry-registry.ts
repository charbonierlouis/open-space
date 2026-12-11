import { DISCOVERY_ENTRY_TTL_MS, type ToolTransport } from "@open-space/shared/domain";
import type { Clock } from "./ports/clock";

/**
 * Où relire une entrée (rangement des secrets) : une source et le nom du serveur. Les chemins qu'il
 * contient restent en mémoire du bridge, jamais envoyés.
 */
export type SourceLocator =
  | { kind: "claude_json_user"; serverName: string }
  | { kind: "claude_json_project"; projectPath: string; serverName: string }
  | { kind: "project_mcp"; directory: string; serverName: string }
  | { kind: "desktop"; serverName: string }
  | { kind: "plugin" };

/** Correspondance `entryId` → source, gardée en mémoire (aucune valeur secrète). */
export interface RememberedEntry {
  entryId: string;
  importable: boolean;
  /** Clé de doublon de la référence découverte : la source relue doit la retrouver à l'identique. */
  key: string;
  /** Transport de la référence proposée (connecteur) : la clé de doublon n'en dépend pas. */
  transport?: ToolTransport;
  locators: SourceLocator[];
}

export type EntryLookup =
  { state: "unknown" } | { state: "expired" } | { state: "found"; entry: RememberedEntry };

interface Memory {
  entries: Map<string, RememberedEntry>;
  expiresAt: number;
}

/**
 * Correspondances `entryId` → source, par connexion. Elles expirent après `DISCOVERY_ENTRY_TTL_MS`
 * (horloge injectée), sont remplacées par une nouvelle découverte et oubliées à la fermeture de la
 * connexion : un `entryId` n'est jamais utilisable depuis une autre connexion.
 */
export class DiscoveredEntryRegistry {
  private readonly memories = new Map<string, Memory>();

  constructor(private readonly clock: Clock) {}

  /** Remplace la mémoire de la connexion par les entrées de la découverte qui vient de finir. */
  replace(connectionId: string, entries: readonly RememberedEntry[]): void {
    // Les mémoires expirées des autres connexions sont oubliées à chaque nouvelle découverte.
    const now = this.clock.now();
    for (const [id, memory] of this.memories) {
      if (id !== connectionId && now >= memory.expiresAt) this.memories.delete(id);
    }
    this.memories.set(connectionId, {
      entries: new Map(entries.map((entry) => [entry.entryId, entry])),
      expiresAt: this.clock.now() + DISCOVERY_ENTRY_TTL_MS,
    });
  }

  lookup(connectionId: string, entryId: string): EntryLookup {
    const memory = this.memories.get(connectionId);
    const entry = memory?.entries.get(entryId);
    if (memory === undefined || entry === undefined) return { state: "unknown" };
    if (this.clock.now() >= memory.expiresAt) return { state: "expired" };
    return { state: "found", entry };
  }

  release(connectionId: string): void {
    this.memories.delete(connectionId);
  }
}
