/**
 * Shared kernel — outils d'un agent (#116, #117) : connecteurs (serveurs MCP), plugins locaux et
 * navigateur. Vocabulaire et règles de validation que le web (catalogue de l'entreprise, contexte
 * Organisation) et le bridge (liaison des outils sur l'ordinateur) doivent partager à l'identique :
 * une commande acceptée par le web mais refusée par le bridge resterait « invalide » sans que
 * l'utilisateur l'ait vu à la saisie (voir docs/architecture.md, « Outils dans les sessions (#117) »).
 *
 * Uniquement des types et des constantes (motifs `RegExp` sans drapeau `g` / `y`, donc sans état,
 * et bornes) : les fonctions de validation restent dans chaque app, qui y ajoute ses règles propres
 * (le bridge : programme résolu dans le `PATH`, dossier des plugins, empreinte, autorisation locale).
 *
 * Aucun type de ce fichier ne porte de secret : les identifiants (clés, jetons) restent dans le
 * coffre local du bridge et ne transitent ni par le serveur ni par le protocole.
 */

/** Sorte d'outil : connecteur (serveur MCP), plugin local ou navigateur (#119). */
export type ToolKind = "connector" | "plugin" | "browser";

/** Transport d'un connecteur : commande locale (`stdio`) ou serveur distant (`http`, `sse`). */
export type ToolTransport = "stdio" | "http" | "sse";

export const TOOL_KINDS = ["connector", "plugin", "browser"] as const satisfies readonly ToolKind[];
export const TOOL_TRANSPORTS = ["stdio", "http", "sse"] as const satisfies readonly ToolTransport[];

/** Identifiant (et unique instance) de l'outil « navigateur » (#119), réservé. */
export const BROWSER_TOOL_ID = "browser";

/**
 * Identifiant d'un outil : slug (minuscules et chiffres séparés par des tirets simples), au plus
 * `MAX_TOOL_ID_LENGTH` caractères. C'est aussi le nom du serveur MCP dans la session : ses outils
 * s'appellent `mcp__<id>__<outil>`.
 */
export const TOOL_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_TOOL_ID_LENGTH = 40;
/** Nom affiché d'un outil (rogné, non vide). */
export const MAX_TOOL_NAME_LENGTH = 80;
export const MAX_TOOL_COMMAND_LENGTH = 300;
export const MAX_TOOL_PATH_LENGTH = 300;
export const MAX_TOOL_URL_LENGTH = 500;
/** Outils d'une entreprise ; borne aussi `task.assign.tools` et `tools.check.tools`. */
export const MAX_COMPANY_TOOLS = 50;

/** Caractères de contrôle : une commande, un chemin ou un nom tient sur une ligne. */
// eslint-disable-next-line no-control-regex -- le motif cible précisément les caractères de contrôle
export const TOOL_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/**
 * Métacaractères de shell, refusés dans la commande d'un connecteur `stdio` : la commande est un
 * programme et ses arguments, lancés par le bridge sans shell, jamais interprétés.
 */
export const SHELL_METACHARACTERS = /[;|&$`<>\n\r]/;

/**
 * Guillemets et barre oblique inverse, refusés dans la commande d'un connecteur `stdio` : sans
 * shell, ils ne regroupent ni n'échappent rien. Les refuser rend le découpage en arguments
 * (`COMMAND_ARGUMENT_SEPARATOR`) sans ambiguïté : ce que l'utilisateur approuve sur l'ordinateur est
 * exactement ce qui est lancé. Conséquence assumée : un argument ne contient jamais d'espace.
 */
export const COMMAND_QUOTING_CHARACTERS = /["'\\]/;

/**
 * Découpage d'une commande `stdio` en programme et arguments : `command.trim().split(...)`. Le
 * premier élément est le programme (`STDIO_PROGRAM_PATTERN`), les suivants ses arguments.
 */
export const COMMAND_ARGUMENT_SEPARATOR = /\s+/;

/**
 * Programme d'un connecteur `stdio` : un nom nu (`npx`, `uvx`, `docker`, `node`), que le bridge
 * résout lui-même en chemin absolu dans le `PATH` (entrées absolues seulement, jamais le dossier
 * courant). Ni chemin relatif (`./serveur`, qui viserait le projet de la tâche), ni chemin absolu
 * (limite assumée du MVP), ni option (`-x`).
 */
export const STDIO_PROGRAM_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/;

const SECRET_WORD = "(?:token|api[_-]?key|apikey|secret|passw(?:or)?d|pwd|credential|bearer)";

/**
 * Secret visible dans une ligne de commande, détecté par mots entiers (« tokenizer-mcp » n'en est
 * pas un) :
 *  - option dont un mot est un nom de secret : `--token x`, `--api-key=x`, `-password x` ;
 *  - affectation d'environnement : `GITHUB_TOKEN=x`, `token=x` ;
 *  - jeton connu en argument (GitHub, OpenAI / Anthropic `sk-`, Slack, AWS, GitLab) ;
 *  - en-tête d'autorisation : `Authorization:`, `Bearer x`, `Basic x`.
 * C'est un filet, pas une garantie : un secret sans forme reconnaissable passerait.
 */
export const SECRET_IN_COMMAND = new RegExp(
  [
    `(?:^|\\s)--?(?:[\\w]+[-_])*${SECRET_WORD}(?:[-_][\\w]+)*(?=[=\\s]|$)`,
    `(?:^|\\s)(?:[A-Za-z0-9]+_)*${SECRET_WORD}(?:_[A-Za-z0-9]+)*=`,
    "(?:^|[\\s=:])(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|glpat-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{10,}|xox[abprs]-[A-Za-z0-9-]{6,}|AKIA[0-9A-Z]{12,})",
    "(?:^|[\\s])authorization\\s*:",
    "(?:^|[\\s=:])(?:bearer|basic)\\s+\\S",
  ].join("|"),
  "i",
);

/**
 * Nom de paramètre d'URL qui désigne un secret (jeton, clé, mot de passe, signature…) : refusé dans
 * l'URL d'un connecteur `http` / `sse`, comme les identifiants (`user:pass@`) et le fragment.
 * Limite assumée : un secret placé dans le CHEMIN de l'URL est indétectable.
 */
export const SECRET_PARAMETER_NAME =
  /token|key|secret|passw|pwd|auth|bearer|credential|sig(?:nature)?$/i;

/**
 * Chemin NON relatif d'un plugin (#148, remonté du web) : racine (`/`, `\`, donc UNC), `~` ou lecteur
 * Windows (`C:`). Le chemin d'un plugin est relatif au dossier des plugins du bridge : un chemin
 * absolu permettrait au site de désigner n'importe quel dossier de l'ordinateur.
 */
export const ABSOLUTE_TOOL_PATH_PATTERN = /^(?:[\\/~]|[A-Za-z]:)/;

/** Séparateurs de segments d'un chemin de plugin : `/` et `\`, quel que soit le système. */
export const TOOL_PATH_SEPARATOR = /[\\/]/;

/**
 * Segment parent, refusé ENTIER dans un chemin de plugin (on sortirait du dossier des plugins) ; un
 * nom de dossier qui contient deux points (`mon..plugin`) reste permis.
 */
export const PARENT_PATH_SEGMENT = "..";

/** Hôtes pour lesquels un connecteur peut être en `http:` ; partout ailleurs, `https:` exigé. */
export const LOCAL_TOOL_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

/**
 * État de liaison d'un outil SUR CET ORDINATEUR, calculé par le bridge à partir de la référence
 * reçue, de ses autorisations locales et de son coffre. Un outil n'est chargé dans une session que
 * s'il est `linked`.
 *  - `linked` : relié, c'est-à-dire accord LOCAL de l'utilisateur (terminal du bridge ou fenêtre de la
 *    coque) pour cette référence EXACTE (son empreinte). Une clé rangée dans le coffre (saisie à la
 *    liaison, ou importée par `tools.store_secrets`) ne suffit JAMAIS : ranger n'est pas relier.
 *  - `unlinked` : rien sur cet ordinateur pour cet outil : à relier (`tool.link`).
 *  - `changed` : relié autrefois, mais la commande, l'adresse ou le chemin a changé depuis :
 *    l'ancienne autorisation et l'ancienne clé ne valent PAS pour la nouvelle référence ; à relier.
 *  - `awaiting_local_approval` : une demande de liaison est affichée sur l'ordinateur (terminal du
 *    bridge) et attend la réponse de l'utilisateur, ou ne peut pas être affichée (`message` le dit).
 *  - `connecting` (#191, v19) : l'utilisateur a accordé la connexion sur l'ordinateur et la page de
 *    connexion du service (OAuth) est ouverte dans le navigateur de l'ordinateur ; le bridge attend
 *    le retour (au plus quelques minutes), puis `linked` ou `unlinked` avec un `message`. N'est émis
 *    que vers une connexion négociée en v19 ou plus ; en dessous, le bridge envoie à la place
 *    `awaiting_local_approval` avec le même `message`.
 *  - `expired` : la clé ou le jeton enregistré est refusé par le service, ou le jeton OAuth n'a pas
 *    pu être renouvelé (#191) : à relier de nouveau.
 *  - `unreachable` : le serveur n'a pas répondu (ou la commande n'a pas démarré) au dernier essai.
 *  - `invalid` : la référence est refusée par les règles du bridge (secret visible, métacaractère,
 *    programme non nu, URL non sûre, chemin hors du dossier des plugins…) ; jamais chargée.
 *  - `unsupported` : sorte d'outil pas encore prise en charge par ce bridge (depuis v9, le navigateur
 *    est pris en charge : réservé aux sortes futures).
 *
 * Navigateur (`kind: "browser"`, v9) : aucune empreinte ni accord pour l'utiliser. `linked` si un
 * navigateur utilisable est présent sur l'ordinateur (Chrome ou Edge installé, Chromium déjà
 * téléchargé avec accord, ou exécutable configuré localement) ; sinon `unlinked` avec un `message`,
 * et `tool.link` affiche dans le terminal la demande de téléchargement de Chromium ; `unreachable`
 * si le téléchargement ou le dernier lancement a échoué.
 */
export type ToolLinkStatus =
  | "linked"
  | "unlinked"
  | "changed"
  | "awaiting_local_approval"
  | "connecting"
  | "expired"
  | "unreachable"
  | "invalid"
  | "unsupported";

export const TOOL_LINK_STATUSES = [
  "linked",
  "unlinked",
  "changed",
  "awaiting_local_approval",
  "connecting",
  "expired",
  "unreachable",
  "invalid",
  "unsupported",
] as const satisfies readonly ToolLinkStatus[];

/**
 * Longueur maximale du `message` d'un état de liaison : phrase du bridge (jamais un secret, jamais
 * la sortie brute d'un serveur), coupée au-delà.
 */
export const MAX_TOOL_LINK_MESSAGE_LENGTH = 200;

/**
 * Méthode de liaison d'un connecteur distant demandée par `tool.link` (#191, v19) :
 *  - `auto` (défaut, champ absent) : le bridge interroge le serveur ; s'il exige OAuth (réponse 401
 *    avec métadonnées de ressource protégée) et permet l'enregistrement dynamique du client, la
 *    liaison passe par la page de connexion du service après l'accord local, sans aucune saisie ;
 *    sinon, comme avant v19 (accord sans clé, ou clé saisie sur l'ordinateur) ;
 *  - `access_key` : jamais OAuth ni navigateur ; la clé d'accès se saisit sur l'ordinateur
 *    (terminal du bridge ou fenêtre de la coque), comme avant v19 (« Avancé › Clé d'accès »).
 * La page ne peut pas imposer OAuth : seul le serveur le déclenche. Sans effet pour une commande
 * locale, un plugin ou le navigateur.
 */
export type ToolLinkMethod = "auto" | "access_key";

export const TOOL_LINK_METHODS = [
  "auto",
  "access_key",
] as const satisfies readonly ToolLinkMethod[];

/**
 * Issue de la sonde d'une adresse de serveur MCP (#192, v20, `tools.probe` → `tools.probed`),
 * calculée par le bridge sans jamais relayer le contenu de la réponse :
 *  - `open` : serveur MCP joignable sans identifiant (`initialize` valide en HTTP, ou flux SSE qui
 *    annonce son `endpoint` pour l'ancien transport) ;
 *  - `oauth` : le serveur répond 401 et ses métadonnées OAuth sont valides : `tool.link` en `auto`
 *    fera la connexion par le service ;
 *  - `key_required` : 401 sans métadonnées OAuth valides, ou 403 : clé saisie sur l'ordinateur ;
 *  - `not_mcp` : l'adresse répond, mais ce n'est pas un serveur MCP (ou la réponse est démesurée) ;
 *  - `unreachable` : réseau, nom inconnu, délai dépassé, serveur saturé (429) ou en erreur (5xx) ;
 *  - `invalid` : adresse refusée par les règles partagées des connecteurs (forme, `http:` vers un
 *    hôte hors `LOCAL_TOOL_HOSTS`, identifiants, fragment, paramètre nommé comme un secret), avant
 *    toute requête ;
 *  - `forbidden_address` : adresse conforme, mais hôte non local en adresse IP littérale de
 *    bouclage, privée ou lien-local : refusée par le bridge avant toute requête (« Avancé » reste
 *    possible) ;
 *  - `rate_limited` : budget de sondes de la connexion épuisé, ou une sonde déjà en cours ; aucune
 *    requête envoyée.
 */
export type ToolProbeOutcome =
  | "open"
  | "oauth"
  | "key_required"
  | "not_mcp"
  | "unreachable"
  | "invalid"
  | "forbidden_address"
  | "rate_limited";

export const TOOL_PROBE_OUTCOMES = [
  "open",
  "oauth",
  "key_required",
  "not_mcp",
  "unreachable",
  "invalid",
  "forbidden_address",
  "rate_limited",
] as const satisfies readonly ToolProbeOutcome[];

/** Forme exigée par le bridge pour `tools.probe.requestId` (sinon `error`). */
export const TOOL_PROBE_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Budget de sondes d'une connexion : au plus `MAX_TOOL_PROBES_PER_WINDOW` sondes qui touchent le
 * réseau par fenêtre glissante de `TOOL_PROBE_WINDOW_MS`, et une seule en cours. Au-delà :
 * `rate_limited`. Les adresses refusées avant toute requête ne comptent pas.
 */
export const MAX_TOOL_PROBES_PER_WINDOW = 10;
export const TOOL_PROBE_WINDOW_MS = 60_000;

/**
 * Durée maximale d'une sonde côté bridge, toutes requêtes comprises : au-delà, l'issue est
 * `unreachable`. Le site attend un peu plus avant de proposer « Avancé ».
 */
export const TOOL_PROBE_DEADLINE_MS = 15_000;
