import type { RoutineApi } from "../application/routine-api";
import { HttpRoutineApi } from "../infrastructure/http-routine-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition des routines côté navigateur : l'API locale par `fetch`. */
export const composeRoutines = (): RoutineApi => new HttpRoutineApi(browserFetch);
