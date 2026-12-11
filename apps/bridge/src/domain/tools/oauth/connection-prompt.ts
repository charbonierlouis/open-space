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

export interface OAuthConnectionInput {
  /** Origine (déjà vérifiée) de la page qui demande la liaison. */
  origin: string;
  toolId: string;
  /** Nom affiché reçu de la page : texte non fiable. */
  name: string;
  connectorUrl: string;
  /** Émetteur retenu dans les métadonnées du connecteur : texte non fiable. */
  authorizationServerUrl: string;
  /** Page d'autorisation annoncée : nommée aussi si son hôte diffère de celui de l'émetteur. */
  authorizationEndpointUrl?: string;
}

const safe = (text: string): string => neutralizeControlCharacters(text);
const cap = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Domaine (et port) affiché, neutralisé ; l'adresse brute si elle est illisible. */
function hostOf(url: string): string {
  try {
    return safe(new URL(url).host);
  } catch {
    return safe(url);
  }
}

/**
 * Demande locale « Ouvrir la connexion à <domaine> ? » : un clic, rien à saisir (`collects: "none"`).
 * Le titre nomme le domaine du connecteur, ce à quoi le jeton donnera accès. Le domaine du serveur
 * d'autorisation est nommé AUSSI quand il diffère : des métadonnées hostiles pourraient pointer
 * ailleurs.
 */
export function describeOAuthConnection(input: OAuthConnectionInput): LinkPrompt {
  const connectorHost = hostOf(input.connectorUrl);
  const serverHost = hostOf(input.authorizationServerUrl);
  const differs = serverHost !== connectorHost;
  const endpointHost =
    input.authorizationEndpointUrl === undefined
      ? serverHost
      : hostOf(input.authorizationEndpointUrl);
  const endpointDiffers = endpointHost !== serverHost;
  const warnings: string[] = [];
  if (differs) {
    warnings.push(
      `Le service confie la connexion à un autre domaine (${serverHost}) : ne continuez que si vous le reconnaissez.`,
    );
  }
  if (endpointDiffers) {
    warnings.push(
      `La page de connexion s'ouvrira sur un autre domaine (${endpointHost}) que celui du serveur d'autorisation.`,
    );
  }
  if ([connectorHost, serverHost, endpointHost].some((host) => host.includes("xn--"))) {
    warnings.push(
      "Un domaine est écrit en caractères internationaux (xn--) : il peut imiter un autre nom.",
    );
  }
  const question = cap(`Ouvrir la connexion à ${connectorHost} ?`, MAX_PROMPT_QUESTION);
  return {
    title: cap(`Ouvrir la connexion à ${connectorHost} ?`, MAX_PROMPT_TITLE),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Outil : ${safe(input.name)} (${safe(input.toolId)})`,
      `  Adresse : ${safe(input.connectorUrl)}`,
      ...(differs ? [`  Serveur d'autorisation : ${serverHost}`] : []),
      ...(endpointDiffers ? [`  Page de connexion : ${endpointHost}`] : []),
      "  La page de connexion du service s'ouvrira dans votre navigateur ; les jetons restent sur cet ordinateur.",
    ]
      .slice(0, MAX_PROMPT_LINES)
      .map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: warnings.slice(0, MAX_PROMPT_WARNINGS).map((w) => cap(w, MAX_PROMPT_WARNING)),
    collects: "none",
    question,
  };
}
