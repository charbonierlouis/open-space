ALTER TABLE "tasks" ADD COLUMN "created_by_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "created_by_agent_source_task_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "created_by_agent_depth" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "created_by_agent_request_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_created_by_agent_request_unique" ON "tasks" USING btree ("company_id","created_by_agent_request_id") WHERE "tasks"."created_by_agent_request_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tasks_created_by_agent_source_idx" ON "tasks" USING btree ("created_by_agent_source_task_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_agent_check" CHECK (("tasks"."created_by_agent_id" IS NULL) = ("tasks"."created_by_agent_source_task_id" IS NULL)
        AND ("tasks"."created_by_agent_id" IS NULL) = ("tasks"."created_by_agent_depth" IS NULL)
        AND ("tasks"."created_by_agent_id" IS NULL) = ("tasks"."created_by_agent_request_id" IS NULL)
        AND ("tasks"."created_by_agent_depth" IS NULL OR "tasks"."created_by_agent_depth" >= 1));