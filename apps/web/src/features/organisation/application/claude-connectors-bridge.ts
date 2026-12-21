import type {
  ClaudeConnector,
  ClaudeConnectorAddFailureReason,
  ClaudeConnectorDraft,
  ClaudeConnectorLoginFailureReason,
  ClaudeConnectorRemoveFailureReason,
  ClaudeConnectorTrustFailureReason,
  ClaudeDesktopConnectorEntry,
  ClaudeDesktopImportFailureReason,
  ClaudeDesktopSourceState,
} from "@open-space/shared/domain";

/** Liste des connecteurs de Claude Code, telle que le bridge la rapporte (`connectors.listed`). */
export type ClaudeConnectorsList =
  | {
      readonly state: "ok";
      readonly connectors: readonly ClaudeConnector[];
      /** Des connecteurs ont été omis (trop nombreux ou illisibles). */
      readonly truncated: boolean;
    }
  | { readonly state: "unavailable" };

/** Réponse à la découverte de Claude Desktop : ses serveurs, ou l'état de la source (sans entrée). */
export type ClaudeDesktopDiscovery =
  | {
      readonly state: "ok";
      readonly entries: readonly ClaudeDesktopConnectorEntry[];
      /** Des entrées ont été omises (trop nombreuses ou illisibles). */
      readonly truncated: boolean;
    }
  | { readonly state: Exclude<ClaudeDesktopSourceState, "ok"> };

/** Ce que les connecteurs signalent : la liste, le résultat d'une connexion, ou la perte du lien. */
export type ConnectorsNotice =
  | { readonly type: "listed"; readonly list: ClaudeConnectorsList }
  | { readonly type: "login_started"; readonly name: string }
  /** Réponse à `discoverClaudeDesktop` (#359, v29). */
  | { readonly type: "claude_desktop_discovered"; readonly discovery: ClaudeDesktopDiscovery }
  | {
      readonly type: "login_failed";
      readonly name: string;
      readonly reason: ClaudeConnectorLoginFailureReason;
    }
  /** La liaison avec l'ordinateur est perdue : la liste n'est plus fiable. */
  | { readonly type: "unlinked" };

/** Issues propres au lien, en plus des raisons du bridge : rien n'est parti, ou aucune réponse reçue. */
export type ConnectorLinkFailure = "not_linked" | "no_answer";

export type ConnectorAddOutcome =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly reason: ClaudeConnectorAddFailureReason | ConnectorLinkFailure };

export type ConnectorRemoveOutcome =
  | { readonly ok: true; readonly name: string }
  | {
      readonly ok: false;
      readonly reason: ClaudeConnectorRemoveFailureReason | ConnectorLinkFailure;
    };

/** Issue d'une demande d'autorisation automatique (`trusted` : l'état obtenu, ou voulu en cas d'échec). */
export type ConnectorTrustOutcome =
  | { readonly ok: true; readonly name: string; readonly trusted: boolean }
  | {
      readonly ok: false;
      readonly reason: ClaudeConnectorTrustFailureReason | ConnectorLinkFailure;
    };

/** Issue de l'import d'une entrée de Claude Desktop (#359) : ajoutée à Claude Code, ou la raison. */
export type ConnectorImportOutcome =
  | { readonly ok: true; readonly name: string }
  | {
      readonly ok: false;
      readonly reason: ClaudeDesktopImportFailureReason | ConnectorLinkFailure;
    };

/** Ce que l'import voit de Claude Desktop : lecture seule bornée (jamais un secret), puis import d'une entrée. */
export type ClaudeDesktopListing =
  | { readonly state: "pending" }
  /** Le bridge n'a pas répondu à temps. */
  | { readonly state: "no_answer" }
  | ClaudeDesktopDiscovery;

/**
 * Port vers les connecteurs de Claude Code (le bridge, derrière une couche anti-corruption). Les
 * connecteurs ne sont PAS dans la base d'Open Space : le bridge les lit et les écrit dans Claude Code,
 * après accord sur l'ordinateur pour un ajout ou un retrait. `add` et `remove` ne rejettent jamais :
 * toute panne est une issue.
 */
export interface ClaudeConnectorsBridge {
  /** Demande la liste (`refresh` : relecture forcée) ; `false` si rien n'est parti. */
  list(refresh?: boolean): boolean;
  add(draft: ClaudeConnectorDraft): Promise<ConnectorAddOutcome>;
  remove(name: string): Promise<ConnectorRemoveOutcome>;
  /**
   * Autorise (`trusted: true`) ou cesse d'autoriser automatiquement un connecteur (#297, v28).
   * L'activation demande un accord sur l'ordinateur ; rien ne change avant qu'il soit donné. Ne rejette jamais.
   */
  trust(name: string, trusted: boolean): Promise<ConnectorTrustOutcome>;
  /** Ouvre la connexion d'un connecteur dans un terminal de l'ordinateur ; `false` si rien n'est parti. */
  login(name: string): boolean;
  /**
   * Demande la découverte des serveurs MCP de Claude Desktop (#359, v29) ; la réponse arrive par
   * `subscribe` (`claude_desktop_discovered`). `false` si rien n'est parti.
   */
  discoverClaudeDesktop(): boolean;
  /**
   * Importe une entrée de la dernière découverte dans Claude Code (accord sur l'ordinateur). Ne rejette
   * jamais : toute panne est une issue.
   */
  importFromClaudeDesktop(entryId: string): Promise<ConnectorImportOutcome>;
  subscribe(listener: (notice: ConnectorsNotice) => void): () => void;
}
