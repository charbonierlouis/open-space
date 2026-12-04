/* eslint-disable no-control-regex -- les expressions ciblent précisément les caractères de contrôle */
import { MAX_EVENT_TEXT_LENGTH, MAX_PERMISSION_TITLE_LENGTH } from "@open-space/shared/contracts";
import { displayableUrl } from "../../domain/browser/displayable-url";
import { parseBrowserToolName } from "../../domain/browser/tool-input";
import { truncate, type Truncated } from "./truncate";

/**
 * Caractères de contrôle (C0, DEL, C1), de direction bidirectionnelle (U+061C, U+200E/F,
 * U+202A–E, U+2066–9), invisibles (U+200B–D, U+2060, U+FEFF) et séparateurs de ligne
 * (U+2028/9) : ils permettraient de masquer, d'inverser ou de repousser hors de la vue du texte
 * affiché à l'utilisateur.
 */
const CONTROL_OR_BIDI =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;
const CONTROL_OR_BIDI_EXCEPT_NEWLINE =
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

const marker = (char: string): string =>
  `[U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`;

/**
 * Remplace les caractères de contrôle et de direction par un marqueur visible `[U+XXXX]`.
 * `keepNewlines` : conserve `\n` (les `\r\n` sont d'abord ramenés à `\n`).
 */
export function neutralizeText(text: string, keepNewlines = false): string {
  if (keepNewlines) {
    return text.replace(/\r\n/g, "\n").replace(CONTROL_OR_BIDI_EXCEPT_NEWLINE, marker);
  }
  return text.replace(CONTROL_OR_BIDI, marker);
}

/** Texte d'une seule ligne : espaces réduits, puis caractères dangereux neutralisés. */
export function singleLine(text: string): string {
  return neutralizeText(text.replace(/\s+/g, " ").trim());
}

/**
 * Coupe au milieu : début + `[…N caractères omis…]` + fin, pour ne jamais cacher la fin d'une
 * commande (`echo <long>; rm -rf ~`). Résultat d'au plus `max` caractères.
 */
export function truncateMiddle(
  text: string,
  max: number = MAX_EVENT_TEXT_LENGTH,
): Truncated<string> {
  if (text.length <= max) return { value: text, truncated: false };
  const label = (omitted: number) => `[…${omitted} caractères omis…]`;
  // Le nombre de caractères omis ne dépasse pas `text.length` : borne haute de la longueur du marqueur.
  const keep = Math.max(2, max - label(text.length).length);
  let head = Math.ceil(keep / 2);
  let tailStart = text.length - Math.floor(keep / 2);
  // Pas de coupe au milieu d'une paire de substitution UTF-16.
  const last = text.charCodeAt(head - 1);
  if (last >= 0xd800 && last <= 0xdbff) head -= 1;
  const first = text.charCodeAt(tailStart);
  if (first >= 0xdc00 && first <= 0xdfff) tailStart += 1;
  const omitted = tailStart - head;
  return {
    value: `${text.slice(0, head)}${label(omitted)}${text.slice(tailStart)}`,
    truncated: true,
  };
}

const str = (input: Record<string, unknown>, key: string): string => {
  const value = input[key];
  return typeof value === "string" ? value : "";
};

/** Chemin ou URL visé par l'outil (premier champ renseigné), sinon chaîne vide. */
export function toolTargetOf(input: Record<string, unknown>): string {
  return (
    str(input, "file_path") ||
    str(input, "notebook_path") ||
    str(input, "path") ||
    str(input, "url")
  );
}

/**
 * Titre d'un outil du navigateur (#120). `observed` (ajouté par le bridge) est l'élément VU dans la
 * page : il passe en premier, la description de l'agent (non fiable) ne vient qu'ensuite.
 */
function browserTitle(tool: string, input: Record<string, unknown>): string | undefined {
  const name = parseBrowserToolName(tool);
  if (name === undefined) return undefined;
  const element = singleLine(str(input, "element"));
  const observed = singleLine(str(input, "observed"));
  if (observed !== "" && (name === "click" || name === "type")) {
    const verb = name === "click" ? "cliquer sur" : "saisir dans";
    const said = element === "" ? "" : ` (l'agent dit : « ${element} »)`;
    return `Navigateur : ${verb} ${observed}${said}`;
  }
  switch (name) {
    case "navigate": {
      const url = str(input, "url");
      // URL affichable : ni identifiants, ni fragment, ni valeur de paramètre secret.
      return url === ""
        ? "Navigateur : ouvrir une page"
        : `Navigateur : ouvrir ${singleLine(displayableUrl(url))}`;
    }
    case "click":
      return element === "" ? "Navigateur : cliquer" : `Navigateur : cliquer sur « ${element} »`;
    case "type":
      return element === ""
        ? "Navigateur : saisir du texte"
        : `Navigateur : saisir dans « ${element} »`;
    case "snapshot":
      return "Navigateur : lire la page";
    case "screenshot":
      return "Navigateur : capturer la page";
  }
}

/** Titre complet (une ligne), avant coupe à `MAX_PERMISSION_TITLE_LENGTH`. */
export function fullPermissionTitle(tool: string, input: Record<string, unknown>): string {
  const browser = browserTitle(tool, input);
  if (browser !== undefined) return browser;
  const line = (key: string): string => singleLine(str(input, key));
  const file = line("file_path") || line("notebook_path") || line("path");
  if (tool === "Bash" && line("command")) return `Exécuter : ${line("command")}`;
  if (["Edit", "MultiEdit", "NotebookEdit"].includes(tool) && file) return `Modifier ${file}`;
  if (tool === "Write" && file) return `Écrire ${file}`;
  if (tool === "Read" && file) return `Lire ${file}`;
  return `Utiliser ${singleLine(tool)}`;
}

/** Titre d'une ligne, coupé à `MAX_PERMISSION_TITLE_LENGTH`. */
export function permissionTitleOf(tool: string, input: Record<string, unknown>): Truncated<string> {
  return truncate(fullPermissionTitle(tool, input), MAX_PERMISSION_TITLE_LENGTH);
}

const DESCRIPTION_LABEL = "Description de l'agent : ";

/**
 * Détail d'une demande de permission, au plus `MAX_EVENT_TEXT_LENGTH` caractères.
 *  - Bash : la COMMANDE d'abord (coupée au milieu si trop longue, pour que sa fin reste visible),
 *    puis la description fournie par le modèle, préfixée comme telle (texte non fiable).
 *  - autres outils : chemin ou URL ; `decisionReason` du SDK en dernier recours.
 * `truncated` : quoi que ce soit a été omis.
 */
export function permissionDetail(
  tool: string,
  input: Record<string, unknown>,
  decisionReason?: string,
): Truncated<string> | undefined {
  if (tool === "Bash") {
    const command = neutralizeText(str(input, "command"), true);
    const description = neutralizeText(str(input, "description"), true).trim();
    const cmd = truncateMiddle(command);
    if (command === "" && description === "") return undefined;
    if (description === "") return cmd;
    const prefix = command === "" ? "" : `${cmd.value}\n\n`;
    const room = MAX_EVENT_TEXT_LENGTH - prefix.length - DESCRIPTION_LABEL.length;
    if (room <= 0) return { value: cmd.value, truncated: true };
    const desc = truncate(description, room);
    return {
      value: `${prefix}${DESCRIPTION_LABEL}${desc.value}`,
      truncated: cmd.truncated || desc.truncated,
    };
  }
  // Navigateur : la raison du bridge (URL affichable comprise), jamais l'URL brute de l'entrée.
  if (parseBrowserToolName(tool) !== undefined) {
    const reason = neutralizeText(typeof decisionReason === "string" ? decisionReason : "", true);
    return reason === "" ? undefined : truncate(reason);
  }
  const content = writtenContentOf(tool, input);
  if (content !== null) {
    // Outils d'écriture : le chemin puis le CONTENU écrit, coupé au milieu (fin visible), pour ne
    // pas approuver un fichier dont la fin resterait cachée.
    const target = neutralizeText(toolTargetOf(input), true);
    const prefix = target === "" ? "" : `${target}\n\n`;
    const room = MAX_EVENT_TEXT_LENGTH - prefix.length;
    if (room <= 0) return truncate(target);
    const body = truncateMiddle(
      content === "" ? "(contenu vide)" : neutralizeText(content, true),
      room,
    );
    return { value: `${prefix}${body.value}`, truncated: body.truncated };
  }
  const text = neutralizeText(
    toolTargetOf(input) || (typeof decisionReason === "string" ? decisionReason : ""),
    true,
  );
  return text === "" ? undefined : truncate(text);
}

/** Contenu écrit par un outil d'écriture (texte lisible), `null` pour les autres outils. */
function writtenContentOf(tool: string, input: Record<string, unknown>): string | null {
  if (tool === "Write") return str(input, "content");
  if (tool === "NotebookEdit") return str(input, "new_source");
  const edit = (e: Record<string, unknown>) =>
    `Remplacer :\n${str(e, "old_string")}\nPar :\n${str(e, "new_string")}`;
  if (tool === "Edit") return edit(input);
  if (tool === "MultiEdit") {
    const edits = Array.isArray(input.edits) ? input.edits : [];
    return edits
      .filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
      .map(edit)
      .join("\n\n");
  }
  return null;
}
