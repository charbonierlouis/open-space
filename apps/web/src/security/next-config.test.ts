import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("next.config", () => {
  // La CSP et les autres en-têtes sont posés par le proxy, à l'exécution : une `headers()` figée au
  // build la dupliquerait et ignorerait une clé Clerk fournie seulement au démarrage.
  it("ne définit pas d'en-têtes de sécurité au build", () => {
    expect(nextConfig.headers).toBeUndefined();
  });
});
