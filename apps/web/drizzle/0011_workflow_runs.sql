-- Exécutions de workflow (#73). Généré par drizzle-kit, puis réordonné à la main : la contrainte
-- d'unicité (company_id, id) des tâches, cible de la clé étrangère composite, doit exister avant elle.
-- Sans risque sur les données existantes : nouvelle table, contrainte ajoutée sur une paire déjà unique
-- (id est la clé primaire). Une exécution est supprimée avec sa tâche (CASCADE).
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_id_id_unique" UNIQUE("company_id","id");--> statement-breakpoint
CREATE TABLE "workflow_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"workflow_id" text NOT NULL,
	"steps" jsonb NOT NULL,
	"max_loops" integer NOT NULL,
	"assignments" jsonb NOT NULL,
	"current_step_id" text NOT NULL,
	"current_attempt_id" uuid,
	"loops" integer NOT NULL,
	"status" text NOT NULL,
	"stop_reason" text,
	"pause_message" text,
	"pending_ko_comment" text,
	"last_work" jsonb,
	"history" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workflow_runs_status_check" CHECK ("workflow_runs"."status" IN ('running', 'paused', 'completed', 'stopped')),
	CONSTRAINT "workflow_runs_stop_reason_check" CHECK ("workflow_runs"."stop_reason" IS NULL OR "workflow_runs"."stop_reason" IN ('too_many_loops', 'user'))
);
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_company_task_fk" FOREIGN KEY ("company_id","task_id") REFERENCES "public"."tasks"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workflow_runs_company_id_idx" ON "workflow_runs" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "workflow_runs_task_id_idx" ON "workflow_runs" USING btree ("task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_runs_one_active_per_task" ON "workflow_runs" USING btree ("task_id") WHERE "workflow_runs"."status" IN ('running', 'paused');
