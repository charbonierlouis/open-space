import { describe, expect, it } from "vitest";
import { customProfileFixture } from "../../../testing/organisation-fixtures";
import { RECRUITMENT_CATALOGUE } from "./recruitment-catalogue";
import {
  GENERIC_WORKFLOW_ROLES,
  isGenericWorkflowRole,
  workflowRoleChecker,
} from "./workflow-role";

describe("rôles génériques d'un workflow", () => {
  it("proposent le développeur et le rédacteur, reliés à des métiers du catalogue", () => {
    expect(GENERIC_WORKFLOW_ROLES.map((role) => role.id)).toEqual(["developer", "writer"]);
    const catalogueIds = new Set(RECRUITMENT_CATALOGUE.map((profile) => profile.id));
    for (const role of GENERIC_WORKFLOW_ROLES) {
      expect(role.label.length).toBeGreaterThan(0);
      expect(role.profileIds.length).toBeGreaterThan(0);
      for (const profileId of role.profileIds) expect(catalogueIds.has(profileId)).toBe(true);
    }
  });

  it("ne reprennent aucun identifiant de profil (un rôle désigne une seule chose)", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(isGenericWorkflowRole(profile.id)).toBe(false);
    }
  });
});

describe("workflowRoleChecker : un rôle valide est générique, un profil de la boutique ou un profil de l'entreprise", () => {
  const custom = customProfileFixture({ id: "profil-perso" });
  const isRole = workflowRoleChecker([custom]);

  it.each(["developer", "writer", "reviewer", "security-reviewer", "qa-tester", "profil-perso"])(
    "accepte %s",
    (role) => expect(isRole(role)).toBe(true),
  );

  it.each(["", "inconnu", "Developer", "profil-d-une-autre-entreprise"])("refuse %j", (role) =>
    expect(isRole(role)).toBe(false),
  );
});
