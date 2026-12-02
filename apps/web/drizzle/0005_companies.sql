CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"owner_user_id" text,
	"claimed_legacy" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "companies_owner_user_id_unique" ON "companies" USING btree ("owner_user_id") WHERE "companies"."owner_user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_single_legacy" ON "companies" USING btree (("owner_user_id" IS NULL)) WHERE "companies"."owner_user_id" IS NULL;--> statement-breakpoint
-- Données existantes : tout ce qui existait avant les comptes appartient à UNE entreprise « héritée »,
-- sans propriétaire ; le premier compte qui se connecte en hérite (voir ResolveCompany). Base vide :
-- aucune entreprise, la première connexion en crée une vide.
INSERT INTO "companies" ("id", "name", "owner_user_id", "claimed_legacy", "created_at", "updated_at")
SELECT gen_random_uuid(), 'Mon entreprise', NULL, false, now(), now()
WHERE EXISTS (SELECT 1 FROM "offices")
   OR EXISTS (SELECT 1 FROM "agents")
   OR EXISTS (SELECT 1 FROM "tasks")
   OR EXISTS (SELECT 1 FROM "custom_profiles")
   OR EXISTS (SELECT 1 FROM "activity_entries");--> statement-breakpoint
ALTER TABLE "offices" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "custom_profiles" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "activity_entries" ADD COLUMN "company_id" uuid;--> statement-breakpoint
UPDATE "offices" SET "company_id" = (SELECT "id" FROM "companies" WHERE "owner_user_id" IS NULL);--> statement-breakpoint
UPDATE "agents" SET "company_id" = (SELECT "id" FROM "companies" WHERE "owner_user_id" IS NULL);--> statement-breakpoint
UPDATE "custom_profiles" SET "company_id" = (SELECT "id" FROM "companies" WHERE "owner_user_id" IS NULL);--> statement-breakpoint
UPDATE "tasks" SET "company_id" = (SELECT "id" FROM "companies" WHERE "owner_user_id" IS NULL);--> statement-breakpoint
UPDATE "activity_entries" SET "company_id" = (SELECT "id" FROM "companies" WHERE "owner_user_id" IS NULL);--> statement-breakpoint
ALTER TABLE "offices" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "custom_profiles" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "activity_entries" ALTER COLUMN "company_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_profiles" ADD CONSTRAINT "custom_profiles_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- L'unicité des emplacements devient propre à chaque entreprise (même nom de contrainte).
ALTER TABLE "offices" DROP CONSTRAINT "offices_slot_unique";--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_slot_unique" UNIQUE("company_id","slot_x","slot_y");--> statement-breakpoint
CREATE INDEX "agents_company_id_idx" ON "agents" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "custom_profiles_company_id_idx" ON "custom_profiles" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "tasks_company_id_idx" ON "tasks" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "activity_entries_company_id_idx" ON "activity_entries" USING btree ("company_id");
