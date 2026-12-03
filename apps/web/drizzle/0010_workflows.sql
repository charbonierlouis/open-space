-- Workflows personnels (#71). Généré par drizzle-kit. Sans risque sur les données existantes : nouvelle
-- table, rattachée à l'entreprise (RESTRICT), étapes en jsonb (validées par le domaine). Les workflows
-- par défaut ne sont pas en base.
CREATE TABLE "workflows" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"start_step_id" text NOT NULL,
	"max_loops" integer NOT NULL,
	"steps" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workflows_max_loops_check" CHECK ("workflows"."max_loops" BETWEEN 1 AND 10)
);
--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workflows_company_id_idx" ON "workflows" USING btree ("company_id");