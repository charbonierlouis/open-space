-- Défense en profondeur (#123) : un agent ou une tâche ne peuvent référencer qu'un bureau ou un agent
-- de LEUR entreprise. Les clés étrangères deviennent composites (company_id, …) ; les contraintes
-- d'unicité (company_id, id) en sont la cible. Écrit à la main à partir de la sortie de drizzle-kit
-- (l'ordre importe : cibles d'abord).
--
-- Sûre sur données existantes : avant tout changement, on vérifie qu'aucune ligne ne croise deux
-- entreprises ; sinon la migration s'arrête (rien n'est modifié, tout est dans une transaction) avec
-- un message qui dit quoi corriger.
DO $$
DECLARE
	crossing integer;
BEGIN
	SELECT
		(SELECT count(*) FROM "agents" a JOIN "offices" o ON o."id" = a."office_id" WHERE o."company_id" <> a."company_id")
		+ (SELECT count(*) FROM "tasks" t JOIN "offices" o ON o."id" = t."office_id" WHERE o."company_id" <> t."company_id")
		+ (SELECT count(*) FROM "tasks" t JOIN "agents" a ON a."id" = t."agent_id" WHERE a."company_id" <> t."company_id")
	INTO crossing;
	IF crossing > 0 THEN
		RAISE EXCEPTION 'Migration 0006 : % ligne(s) d''agents ou de tâches référencent un bureau ou un agent d''une autre entreprise ; corriger ces données avant de migrer.', crossing;
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_company_id_id_unique" UNIQUE("company_id","id");--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_company_id_id_unique" UNIQUE("company_id","id");--> statement-breakpoint
ALTER TABLE "agents" DROP CONSTRAINT "agents_office_id_offices_id_fk";--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_office_id_offices_id_fk";--> statement-breakpoint
ALTER TABLE "tasks" DROP CONSTRAINT "tasks_agent_id_agents_id_fk";--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_company_office_fk" FOREIGN KEY ("company_id","office_id") REFERENCES "public"."offices"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_office_fk" FOREIGN KEY ("company_id","office_id") REFERENCES "public"."offices"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_agent_fk" FOREIGN KEY ("company_id","agent_id") REFERENCES "public"."agents"("company_id","id") ON DELETE restrict ON UPDATE no action;
