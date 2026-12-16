import { MAX_TOOL_NAME_LENGTH } from "@open-space/shared/domain";

// Adresse d'un serveur MCP collée par l'utilisateur (#194) : ce qu'on en affiche (domaine), le nom
// proposé et le transport par défaut. Pur : aucune requête, l'adresse n'est jamais validée ici (le
// bridge la sonde, `addTool` la valide).

/** Le domaine d'une adresse (nom d'hôte, sans « www. »), `null` si elle est illisible. */
export function addressDomain(url: string): string | null {
  try {
    const host = new URL(url.trim()).hostname.toLowerCase().replace(/^www\./, "");
    return host === "" ? null : host;
  } catch {
    return null;
  }
}

/** Nom proposé : celui qu'annonce le serveur, sinon le domaine de l'adresse ; modifiable ensuite. */
export function suggestConnectorName(serverName: string | undefined, url: string): string {
  const announced = serverName?.trim() ?? "";
  const name = announced !== "" ? announced : (addressDomain(url) ?? "");
  return name.slice(0, MAX_TOOL_NAME_LENGTH);
}

/** Transport quand le serveur ne l'a pas annoncé : `sse` si l'adresse se termine par `/sse`, sinon `http`. */
export function transportOfAddress(url: string): "http" | "sse" {
  try {
    return /\/sse\/?$/i.test(new URL(url.trim()).pathname) ? "sse" : "http";
  } catch {
    return "http";
  }
}
