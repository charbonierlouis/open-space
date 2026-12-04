ALTER TABLE "custom_profiles" RENAME COLUMN "speed" TO "model";--> statement-breakpoint
ALTER TABLE "custom_profiles" DROP CONSTRAINT "custom_profiles_speed_check";--> statement-breakpoint
-- Migration douce : l'ancienne rapidité devient l'alias de modèle équivalent (#125).
UPDATE "custom_profiles" SET "model" = CASE "model" WHEN 'fast' THEN 'haiku' WHEN 'balanced' THEN 'sonnet' WHEN 'capable' THEN 'opus' ELSE "model" END;--> statement-breakpoint
ALTER TABLE "custom_profiles" ADD CONSTRAINT "custom_profiles_model_check" CHECK ("custom_profiles"."model" IN ('default', 'haiku', 'sonnet', 'opus'));
