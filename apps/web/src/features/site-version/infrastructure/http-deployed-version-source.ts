import type { DeployedVersionSource } from "../application/watch-site-version";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Lit l'identifiant du déploiement en ligne sur `/api/version` (jamais mis en cache). */
export class HttpDeployedVersionSource implements DeployedVersionSource {
  constructor(private readonly doFetch: Fetch = (url, init) => fetch(url, init)) {}

  async fetch(): Promise<string | null> {
    const response = await this.doFetch("/api/version", { cache: "no-store" });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const id = (body as { deploymentId?: unknown } | null)?.deploymentId;
    return typeof id === "string" && id !== "" ? id : null;
  }
}
