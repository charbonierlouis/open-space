// Lien d'appairage (#80) : l'URL que « Ouvrir Open Space » ouvre pour relier la page sans saisie.

/**
 * `<origine du site>/relier#code=…&port=…` : seule l'origine de `webUrl` est gardée (ni chemin, ni
 * requête, ni fragment, ni identifiants). Le code est dans le fragment : il n'est jamais envoyé au
 * serveur. Renvoie `null` si `webUrl` n'est pas une URL http(s).
 */
export function buildLinkUrl(webUrl: string, code: string, port: number): string | null {
  let url: URL;
  try {
    url = new URL(webUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return `${url.origin}/relier#code=${code}&port=${port}`;
}
