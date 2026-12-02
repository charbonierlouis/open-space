/** Remplaçant d'un secret dans les journaux. */
const MASK = "[masqué]";
/** En deçà, une « valeur secrète » masquerait n'importe quel mot : on l'ignore. */
const MIN_SECRET_LENGTH = 6;

/** Noms de variables d'environnement dont la valeur est secrète (jamais les `NEXT_PUBLIC_*`). */
const SENSITIVE_NAME = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|DATABASE_URL|API_KEY|(?:^|_)KEY$/i;

/** En-têtes de requête qui portent une identité ou un secret. */
const SENSITIVE_HEADERS = ["authorization", "proxy-authorization", "x-api-key"];

/** Remplace chaque occurrence des secrets (les plus longs d'abord, pour ne rien laisser dépasser). */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  return [...secrets]
    .filter((secret) => secret.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length)
    .reduce((masked, secret) => masked.split(secret).join(MASK), text);
}

/**
 * Valeurs sensibles de l'environnement (clé secrète Clerk, URL de base et son mot de passe, jetons…),
 * à masquer des journaux. Calculé une fois à la composition, jamais journalisé lui-même.
 */
export function sensitiveEnvValues(env: Readonly<Record<string, string | undefined>>): string[] {
  return Object.entries(env).flatMap(([name, value]) => {
    if (!value || name.startsWith("NEXT_PUBLIC_") || !SENSITIVE_NAME.test(name)) return [];
    return [value, ...urlPassword(value)];
  });
}

function urlPassword(value: string): string[] {
  try {
    const { password } = new URL(value);
    return password ? [decodeURIComponent(password), password] : [];
  } catch {
    return [];
  }
}

/** Secrets portés par la requête : en-têtes d'authentification (valeur et jeton Bearer) et cookies. */
export function requestSecrets(request: Request): string[] {
  const secrets: string[] = [];
  for (const name of SENSITIVE_HEADERS) {
    const value = request.headers.get(name);
    if (!value) continue;
    secrets.push(value);
    const token = /^(?:Bearer|Basic)\s+(.+)$/i.exec(value)?.[1];
    if (token) secrets.push(token);
  }
  const cookie = request.headers.get("cookie");
  if (cookie) {
    secrets.push(cookie);
    for (const pair of cookie.split(";")) {
      const value = pair.slice(pair.indexOf("=") + 1).trim();
      if (value) secrets.push(value);
    }
  }
  return secrets;
}
