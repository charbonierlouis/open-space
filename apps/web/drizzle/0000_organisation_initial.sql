CREATE TABLE "activity_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"office_id" uuid,
	"agent_id" uuid,
	"task_id" uuid,
	"message" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"system_prompt" text NOT NULL,
	"allowed_tools" text[] NOT NULL,
	"tool_approval" text NOT NULL,
	"model" text NOT NULL,
	"appearance" jsonb NOT NULL,
	"office_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agents_tool_approval_check" CHECK ("agents"."tool_approval" IN ('ask_always', 'auto_read_only'))
);
--> statement-breakpoint
CREATE TABLE "offices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"working_directory" text NOT NULL,
	"seats" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "offices_seats_check" CHECK ("offices"."seats" BETWEEN 3 AND 6)
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"status" text NOT NULL,
	"office_id" uuid NOT NULL,
	"agent_id" uuid,
	"result" text,
	"result_truncated" boolean NOT NULL,
	"failure" jsonb,
	"usage" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tasks_status_check" CHECK ("tasks"."status" IN ('todo', 'in_progress', 'review', 'done'))
);
--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_office_id_offices_id_fk" FOREIGN KEY ("office_id") REFERENCES "public"."offices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_entries_at_id_idx" ON "activity_entries" USING btree ("at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "activity_entries_office_id_idx" ON "activity_entries" USING btree ("office_id");--> statement-breakpoint
CREATE INDEX "activity_entries_agent_id_idx" ON "activity_entries" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "activity_entries_task_id_idx" ON "activity_entries" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "agents_office_id_idx" ON "agents" USING btree ("office_id");--> statement-breakpoint
CREATE INDEX "tasks_office_id_status_idx" ON "tasks" USING btree ("office_id","status");--> statement-breakpoint
CREATE INDEX "tasks_agent_id_idx" ON "tasks" USING btree ("agent_id");