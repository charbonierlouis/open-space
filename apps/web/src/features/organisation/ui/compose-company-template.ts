import type { CompanyTemplateApi } from "../application/company-template-api";
import { HttpCompanyTemplateApi } from "../infrastructure/http-company-template-api";
import { browserFetch } from "./browser-fetch";

/** Racine de composition navigateur des modèles d'entreprise : `fetch` même origine. */
export const composeCompanyTemplates = (): CompanyTemplateApi =>
  new HttpCompanyTemplateApi(browserFetch);
