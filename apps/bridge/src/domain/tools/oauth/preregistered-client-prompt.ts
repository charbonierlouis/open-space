import { neutralizeControlCharacters } from "../../text/neutralize";
import {
  MAX_PROMPT_LINE,
  MAX_PROMPT_LINES,
  MAX_PROMPT_QUESTION,
  MAX_PROMPT_TITLE,
  MAX_PROMPT_WARNING,
  MAX_PROMPT_WARNINGS,
  type LinkPrompt,
} from "../link-prompt";

export interface PreregisteredClientInput {
  /** Origine (déjà vérifiée) de la page qui demande la liaison. */
  origin: string;
  toolId: string;
  /** Nom affiché reçu de la page : texte non fiable. */
  name: string;
  connectorUrl: string;
  /** Émetteur retenu dans les métadonnées du connecteur : texte non fiable. */
  authorizationServerUrl: string;
  /** Adresse de retour exacte à déclarer chez le service (celle que le bridge écoutera vraiment). */
  redirectUri: string;
}

const safe = (text: string): string => neutralizeControlCharacters(text);
const cap = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

function hostOf(url: string): string {
  try {
    return safe(new URL(url).host);
  } catch {
    return safe(url);
  }
}

/**
 * Demande locale d'un client OAuth préenregistré (#286), posée quand le service n'accepte pas
 * l'enregistrement automatique d'Open Space (`collects: "oauth_client"`, jamais une clé fixe). Elle dit
 * pourquoi, affiche l'adresse de retour EXACTE à déclarer chez le service, puis l'identifiant client et
 * le secret facultatif sont saisis. Elle ne promet pas qu'un service précis acceptera le client : seul
 * ce service en décide. Tout le texte reçu est neutralisé.
 */
export function describePreregisteredOAuthClient(input: PreregisteredClientInput): LinkPrompt {
  const connectorHost = hostOf(input.connectorUrl);
  const serverHost = hostOf(input.authorizationServerUrl);
  const warnings: string[] = [];
  if (serverHost !== connectorHost) {
    warnings.push(
      `Le service confie la connexion à un autre domaine (${serverHost}) : ne continuez que si vous le reconnaissez.`,
    );
  }
  if ([connectorHost, serverHost].some((host) => host.includes("xn--"))) {
    warnings.push(
      "Un domaine est écrit en caractères internationaux (xn--) : il peut imiter un autre nom.",
    );
  }
  return {
    title: cap(`Client OAuth requis pour ${connectorHost}`, MAX_PROMPT_TITLE),
    lines: [
      `  ${connectorHost} n'accepte pas la connexion automatique d'Open Space.`,
      `  Origine : ${safe(input.origin)}`,
      `  Outil : ${safe(input.name)} (${safe(input.toolId)})`,
      `  Adresse : ${safe(input.connectorUrl)}`,
      ...(serverHost !== connectorHost ? [`  Serveur d'autorisation : ${serverHost}`] : []),
      "  Pour continuer, créez une application OAuth chez ce service et déclarez-y cette adresse de retour :",
      `    ${safe(input.redirectUri)}`,
      "  Saisissez ensuite son identifiant client, puis son secret si le service en a fourni un (facultatif).",
      "  Le service reste libre d'accepter ou de refuser ce client ; la connexion peut donc échouer chez lui.",
      "  L'identifiant et le secret restent sur cet ordinateur.",
    ]
      .slice(0, MAX_PROMPT_LINES)
      .map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: warnings.slice(0, MAX_PROMPT_WARNINGS).map((w) => cap(w, MAX_PROMPT_WARNING)),
    collects: "oauth_client",
    question: cap(
      "Saisir l'identifiant client d'une application créée chez ce service ? (oui/non, non par défaut) : ",
      MAX_PROMPT_QUESTION,
    ),
  };
}
