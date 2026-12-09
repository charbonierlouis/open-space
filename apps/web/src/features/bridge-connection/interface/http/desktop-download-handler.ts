import type { DesktopSystem } from "../../domain/desktop-download";
import { parseDesktopSystem } from "../../domain/desktop-download";

/** Ce que la route demande au cas d'usage : l'adresse de l'installeur d'un système. */
export interface DesktopDownloadResolver {
  execute(system: DesktopSystem): Promise<string>;
}

/**
 * `GET /api/desktop/download?os=…` : publique (aucune identité, aucune donnée d'entreprise). Redirige
 * vers l'installeur du système demandé ; `os` appartient à une liste fermée.
 */
export async function getDesktopDownload(
  request: Request,
  resolver: DesktopDownloadResolver,
): Promise<Response> {
  const system = parseDesktopSystem(new URL(request.url).searchParams.get("os"));
  if (!system) {
    return Response.json(
      { error: "Système inconnu : mac-arm64, mac-x64, windows ou linux." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const location = await resolver.execute(system);
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}
