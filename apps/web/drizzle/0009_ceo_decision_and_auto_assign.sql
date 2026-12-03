-- Décision du CEO (#88). Généré par drizzle-kit. Sans risque sur les données existantes : réglage
-- « Laisser le CEO confier directement » désactivé par défaut (DEFAULT false NOT NULL), décision de
-- tâche nulle (aucune tâche existante n'est passée par le CEO).
ALTER TABLE "companies" ADD COLUMN "ceo_auto_assign" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "ceo_decision" jsonb;
