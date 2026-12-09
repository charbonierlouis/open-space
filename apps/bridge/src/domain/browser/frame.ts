import type { Id } from "@open-space/shared/domain";

/** Image du navigateur d'un agent destinée à UNE connexion qui regarde (jamais diffusée). */
export interface BrowserFrame {
  agentId: Id;
  taskId: Id;
  /** Numéro croissant dans la session de navigation (des trous sont normaux : images sautées). */
  seq: number;
  /** JPEG en base64, sans préfixe. */
  data: string;
  width: number;
  height: number;
  /** URL affichable de la page. */
  url: string;
  /** Horloge du bridge (ms depuis l'epoch). */
  timestamp: number;
}
