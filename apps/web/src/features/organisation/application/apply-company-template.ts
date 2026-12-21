import { findCompanyTemplate, templateSeats } from "../domain/company-template";
import { conflict, type OrganisationError } from "../domain/errors";
import { findRecruitmentProfile, hireDraftOf } from "../domain/recruitment-catalogue";
import { ensureProfileNotHired } from "../domain/staffing";
import { err, ok, type Result } from "../domain/result";
import type { ToolDraft } from "../domain/tool";
import { AddCompanyTool } from "./add-company-tool";
import { HireAgent } from "./hire-agent";
import { OpenOffice } from "./open-office";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

export interface ApplyCompanyTemplateInput {
  readonly templateId: string;
  /**
   * Projet (dossier relatif du bridge) des bureaux du modèle, par clé de bureau. Facultatif (#138) :
   * un bureau sans entrée (ou vide) est créé sans projet, à choisir plus tard ; aucun bridge requis.
   */
  readonly projects: Readonly<Record<string, string>>;
  /**
   * Outils choisis à l'étape 3 (#116), facultatifs : ajoutés à l'entreprise dans la même transaction.
   * Les bureaux et agents du modèle sont en `inherit` : ils reçoivent tous ces outils.
   */
  readonly tools?: readonly ToolDraft[];
}

export interface AppliedTemplate {
  readonly offices: number;
  readonly agents: number;
}

/** Refus levé pour annuler la transaction : l'unité de travail n'annule que sur une exception. */
class TemplateRefused extends Error {
  constructor(readonly error: OrganisationError) {
    super(error.message);
  }
}

/**
 * Cas d'usage (#84) : appliquer un modèle d'entreprise à l'entreprise courante — ses bureaux
 * (placés sur l'étage par les règles de #43, autour du bureau du CEO) et ses agents, en **une seule
 * transaction** : tout est créé, ou rien. Réservé à une entreprise sans bureau standard (le bureau
 * du CEO ne compte pas), donc juste après sa création. Le projet de chaque bureau est facultatif
 * (#138) : sans projet, le bureau est créé « sans projet » et le projet se choisit plus tard
 * (modification du bureau) ; le cas d'usage n'appelle jamais le bridge.
 */
export class ApplyCompanyTemplate {
  private readonly openOffice: OpenOffice;
  private readonly hireAgent: HireAgent;
  private readonly addTool: AddCompanyTool;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    ids: IdGenerator,
    clock: Clock,
  ) {
    this.openOffice = new OpenOffice(uow, ids, clock);
    this.hireAgent = new HireAgent(uow, ids, clock);
    this.addTool = new AddCompanyTool(uow);
  }

  async execute(
    input: ApplyCompanyTemplateInput,
  ): Promise<Result<AppliedTemplate, OrganisationError>> {
    const template = findCompanyTemplate(input.templateId);
    if (!template) {
      return err({
        code: "unknown_reference",
        field: "templateId",
        message: "Modèle d'entreprise inconnu.",
      });
    }
    try {
      return await this.uow.run(async (tx) => {
        const existing = await tx.offices.list();
        if (existing.some((office) => office.kind === "standard")) {
          return conflict(
            "company_not_empty",
            "Un modèle s'applique à une entreprise sans bureau.",
          );
        }
        for (const draft of input.tools ?? []) {
          const added = await this.addTool.executeIn(tx, draft);
          if (!added.ok) throw new TemplateRefused(added.error);
        }
        let agents = 0;
        for (const office of template.offices) {
          const opened = await this.openOffice.executeIn(tx, {
            name: office.name,
            workingDirectory: input.projects[office.key] ?? "",
            seats: templateSeats(office.profileIds.length),
            ambiance: office.ambiance,
          });
          if (!opened.ok) throw new TemplateRefused(opened.error);
          for (const profileId of office.profileIds) {
            // Les profils du catalogue sont vérifiés par ses tests : un profil absent serait un bug.
            const profile = findRecruitmentProfile(profileId);
            if (!profile) throw new Error(`Profil inconnu dans le modèle : ${profileId}`);
            // Un profil déjà embauché (#299) n'est pas dupliqué : le modèle s'applique sans lui.
            const present = ensureProfileNotHired(profile.id, await tx.agents.list());
            if (!present.ok) continue;
            const hired = await this.hireAgent.executeIn(tx, {
              ...hireDraftOf(profile),
              profileId: profile.id,
              officeId: opened.value.id,
            });
            if (!hired.ok) throw new TemplateRefused(hired.error);
            agents += 1;
          }
        }
        return ok({ offices: template.offices.length, agents });
      });
    } catch (error) {
      if (error instanceof TemplateRefused) return err(error.error);
      throw error;
    }
  }
}
