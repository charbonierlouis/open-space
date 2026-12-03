-- Une étape de workflow désigne un agent (`agentId`), plus un rôle (#74). Généré par drizzle-kit
-- (suppression de la colonne `workflow_runs.assignments`), complété à la main : les données d'abord.
-- Workflows de l'entreprise existants : le champ `role` disparaît et `agentId` vaut null, c'est-à-dire
-- « à réparer » (l'utilisateur choisit un agent par étape) ; rien d'autre ne change.
-- Exécutions existantes : chaque étape de l'instantané reprend l'agent qui était affecté à son rôle
-- (colonne `assignments`, supprimée ensuite) ; elles restent lisibles et ne changent pas de cours.
UPDATE "workflows" SET "steps" = COALESCE((
	SELECT jsonb_agg((step - 'role') || jsonb_build_object('agentId', NULL) ORDER BY position)
	FROM jsonb_array_elements("workflows"."steps") WITH ORDINALITY AS t(step, position)
), '[]'::jsonb);--> statement-breakpoint
UPDATE "workflow_runs" SET "steps" = COALESCE((
	SELECT jsonb_agg(
		(step - 'role') || jsonb_build_object('agentId', "workflow_runs"."assignments" -> (step ->> 'role'))
		ORDER BY position
	)
	FROM jsonb_array_elements("workflow_runs"."steps") WITH ORDINALITY AS t(step, position)
), '[]'::jsonb);--> statement-breakpoint
ALTER TABLE "workflow_runs" DROP COLUMN "assignments";
