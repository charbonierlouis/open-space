ALTER TABLE "tasks" ADD COLUMN "attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "attempt_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_attempt_check" CHECK (("tasks"."attempt_id" IS NULL) = ("tasks"."attempt_claimed_at" IS NULL));