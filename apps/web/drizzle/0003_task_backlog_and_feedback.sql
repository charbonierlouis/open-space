ALTER TABLE "tasks" DROP CONSTRAINT "tasks_status_check";--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "feedback" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "reviewed_result" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "reviewed_result_truncated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_status_check" CHECK ("tasks"."status" IN ('backlog', 'todo', 'in_progress', 'review', 'done'));--> statement-breakpoint
-- Données existantes : une tâche à faire sans agent n'est pas confiée à quelqu'un, c'est une idée notée (backlog).
UPDATE "tasks" SET "status" = 'backlog' WHERE "status" = 'todo' AND "agent_id" IS NULL;
