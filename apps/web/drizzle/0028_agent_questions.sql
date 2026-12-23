ALTER TABLE "routine_skips" DROP CONSTRAINT "routine_skips_reason_check";--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pending_question" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "exchanges" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "routine_skips" ADD CONSTRAINT "routine_skips_reason_check" CHECK ("routine_skips"."reason" IN ('computer_off', 'previous_running', 'previous_paused', 'previous_question', 'assignee_unavailable'));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_pending_question_check" CHECK ("tasks"."pending_question" IS NULL OR "tasks"."status" = 'in_progress');