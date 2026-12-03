import type { ToolsApi } from "../application/tools-api";
import { HttpToolsApi } from "../infrastructure/http-tools-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition navigateur des outils : `fetch` même origine. */
export const composeTools = (): ToolsApi => new HttpToolsApi(browserFetch);
