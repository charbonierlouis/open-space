ALTER TABLE "tasks" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
-- Tâches déjà terminées (#449) : leur dernière modification sert de date de fin.
UPDATE "tasks" SET "completed_at" = "updated_at" WHERE "status" = 'done';
