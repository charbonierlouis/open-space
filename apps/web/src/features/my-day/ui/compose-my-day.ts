import { MyDayStore } from "../application/my-day-store";
import { HttpActivityHistory } from "../infrastructure/http-activity-history";

/**
 * Racine de composition du contexte : le journal d'activité lu par `fetch` (fourni par la
 * composition de la page, qui gère la perte de session) et le magasin de « Ma journée ».
 */
export function composeMyDay(fetchJson: (url: string) => Promise<Response>): MyDayStore {
  return new MyDayStore(new HttpActivityHistory(fetchJson));
}
