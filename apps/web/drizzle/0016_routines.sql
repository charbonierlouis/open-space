CREATE TABLE "routine_skips" (
	"company_id" uuid NOT NULL,
	"routine_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"missed_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routine_skips_pk" PRIMARY KEY("routine_id","due_at"),
	CONSTRAINT "routine_skips_reason_check" CHECK ("routine_skips"."reason" IN ('computer_off', 'previous_running', 'assignee_unavailable')),
	CONSTRAINT "routine_skips_missed_count_check" CHECK ("routine_skips"."missed_count" >= 1)
);
--> statement-breakpoint
CREATE TABLE "routines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"office_id" uuid NOT NULL,
	"assignee_kind" text NOT NULL,
	"assignee_agent_id" uuid,
	"assignee_workflow_id" text,
	"schedule" jsonb NOT NULL,
	"time_zone" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"missed_policy" text NOT NULL,
	"status" text NOT NULL,
	"next_due_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "routines_company_id_id_unique" UNIQUE("company_id","id"),
	CONSTRAINT "routines_status_check" CHECK ("routines"."status" IN ('active', 'paused')),
	CONSTRAINT "routines_missed_policy_check" CHECK ("routines"."missed_policy" IN ('run_once', 'skip')),
	CONSTRAINT "routines_assignee_check" CHECK (("routines"."assignee_kind" = 'agent' AND "routines"."assignee_agent_id" IS NOT NULL AND "routines"."assignee_workflow_id" IS NULL)
        OR ("routines"."assignee_kind" = 'ceo' AND "routines"."assignee_agent_id" IS NULL AND "routines"."assignee_workflow_id" IS NULL)
        OR ("routines"."assignee_kind" = 'workflow' AND "routines"."assignee_agent_id" IS NULL AND "routines"."assignee_workflow_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "routine_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "routine_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "routine_manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "routine_skips" ADD CONSTRAINT "routine_skips_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routine_skips" ADD CONSTRAINT "routine_skips_company_routine_fk" FOREIGN KEY ("company_id","routine_id") REFERENCES "public"."routines"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_company_office_fk" FOREIGN KEY ("company_id","office_id") REFERENCES "public"."offices"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_company_agent_fk" FOREIGN KEY ("company_id","assignee_agent_id") REFERENCES "public"."agents"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "routines_company_id_idx" ON "routines" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "routines_due_idx" ON "routines" USING btree ("next_due_at") WHERE "routines"."status" = 'active' AND "routines"."next_due_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_routine_fk" FOREIGN KEY ("company_id","routine_id") REFERENCES "public"."routines"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_routine_due_unique" ON "tasks" USING btree ("routine_id","routine_due_at") WHERE "tasks"."routine_id" IS NOT NULL AND NOT "tasks"."routine_manual";--> statement-breakpoint
CREATE INDEX "tasks_routine_id_idx" ON "tasks" USING btree ("routine_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_routine_check" CHECK (("tasks"."routine_id" IS NULL) = ("tasks"."routine_due_at" IS NULL));