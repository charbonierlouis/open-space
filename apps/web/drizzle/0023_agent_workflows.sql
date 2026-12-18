ALTER TABLE "workflow_runs" ADD COLUMN "started_by_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD COLUMN "started_by_agent_source_task_id" uuid;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD COLUMN "started_by_agent_request_id" text;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "created_by_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "created_by_agent_source_task_id" uuid;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "created_by_agent_request_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_runs_started_by_agent_request_unique" ON "workflow_runs" USING btree ("company_id","started_by_agent_request_id") WHERE "workflow_runs"."started_by_agent_request_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "workflow_runs_started_by_agent_source_idx" ON "workflow_runs" USING btree ("started_by_agent_source_task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflows_created_by_agent_request_unique" ON "workflows" USING btree ("company_id","created_by_agent_request_id") WHERE "workflows"."created_by_agent_request_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "workflows_created_by_agent_source_idx" ON "workflows" USING btree ("created_by_agent_source_task_id");--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_started_by_agent_check" CHECK (("workflow_runs"."started_by_agent_id" IS NULL) = ("workflow_runs"."started_by_agent_source_task_id" IS NULL)
        AND ("workflow_runs"."started_by_agent_id" IS NULL) = ("workflow_runs"."started_by_agent_request_id" IS NULL));--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_created_by_agent_check" CHECK (("workflows"."created_by_agent_id" IS NULL) = ("workflows"."created_by_agent_source_task_id" IS NULL)
        AND ("workflows"."created_by_agent_id" IS NULL) = ("workflows"."created_by_agent_request_id" IS NULL));