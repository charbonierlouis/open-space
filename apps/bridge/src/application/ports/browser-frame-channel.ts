import type { BrowserFrame } from "../../domain/browser/frame";

/**
 * Canal des images vers UNE connexion précise (jamais une diffusion, jamais le journal, jamais le
 * serveur). Les images ne sont jamais mises en file : si la connexion prend du retard, on saute.
 */
export interface BrowserFrameChannel {
  /** La connexion n'a pas fini d'écouler ce qu'on lui a envoyé (ou n'existe plus) : sauter l'image. */
  isCongested(watcherId: string): boolean;
  send(watcherId: string, frame: BrowserFrame): void;
}

