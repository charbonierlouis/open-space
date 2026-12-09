import { desktopDownloadResponse } from "@/features/bridge-connection/interface/http/compose-desktop-download";

/** Télécharge l'application de bureau : redirige vers l'installeur de la dernière Release (#82). */
export async function GET(request: Request) {
  return desktopDownloadResponse(request);
}
