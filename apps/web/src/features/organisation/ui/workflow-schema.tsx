import type { Workflow } from "../domain/workflow";
import { schemaAriaLabel, workflowSchema, type SchemaBranch } from "./workflow-schema-view";

const branchText = (branch: SchemaBranch): string =>
  branch.target.kind === "end"
    ? "fin"
    : `${branch.loop ? "retour à " : ""}${branch.target.position}. ${branch.target.title}`;

/**
 * Mini-schéma des étapes : une pastille numérotée par étape (travail ou contrôle), et sous chaque étape ses
 * suites (« Ensuite », « Si c'est bon », « Si ce n'est pas bon », avec « retour à » pour une boucle).
 * Lu d'un bloc par les lecteurs d'écran (`aria-label` = le schéma en phrases) ; vertical, donc sans
 * défilement horizontal à 390 px.
 */
export function WorkflowSchema({
  workflow,
}: {
  workflow: Pick<Workflow, "name" | "steps" | "startStepId">;
}) {
  const steps = workflowSchema(workflow);
  return (
    <ol
      role="img"
      aria-label={schemaAriaLabel(workflow)}
      className="flex flex-col gap-1.5 rounded-xl bg-[#F5F3EF] p-2.5"
    >
      {steps.map((step) => (
        <li key={step.id} className="flex flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2 text-sm font-bold">
            <span
              aria-hidden="true"
              className={`flex size-6 shrink-0 items-center justify-center text-xs text-white ${
                step.type === "check"
                  ? "rotate-45 rounded-md bg-[#B45309]"
                  : "rounded-full bg-[#4F46E5]"
              }`}
            >
              <span className={step.type === "check" ? "-rotate-45" : ""}>{step.position}</span>
            </span>
            <span className="min-w-0 break-words">{step.title}</span>
            <span className="shrink-0 text-xs font-medium text-[#4B4A55]">
              {step.type === "check" ? "contrôle" : "travail"}
            </span>
          </span>
          <ul className="ml-8 flex flex-col text-xs text-[#4B4A55]">
            {step.branches.map((branch) => (
              <li key={branch.label} className="break-words">
                <span aria-hidden="true">{branch.loop ? "↺ " : "→ "}</span>
                {branch.label} : {branchText(branch)}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
