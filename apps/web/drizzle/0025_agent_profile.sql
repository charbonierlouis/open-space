ALTER TABLE "agents" ADD COLUMN "profile_id" text;--> statement-breakpoint
-- Rattrapage au mieux (#299) : pour chaque entreprise et chaque métier du catalogue intégré, l'agent
-- embauché le plus ancien est rattaché au profil ; les doublons (« Designer (2) ») et les agents au
-- métier inconnu restent sans profil. Table de correspondance figée à la date de la migration.
UPDATE "agents" SET "profile_id" = "ranked"."profile_id"
FROM (
  SELECT "a"."id", "a"."company_id", "c"."profile_id",
    row_number() OVER (PARTITION BY "a"."company_id", "c"."profile_id" ORDER BY "a"."created_at", "a"."id") AS "rank"
  FROM "agents" "a"
  JOIN (VALUES
  ('frontend-developer', 'Développeuse front-end'),
  ('backend-developer', 'Développeur back-end'),
  ('reviewer', 'Code reviewer'),
  ('qa-tester', 'Testeur QA'),
  ('documentation-writer', 'Rédactrice technique'),
  ('head-of-engineering', 'Head of Engineering'),
  ('frontend-lead', 'Lead front-end'),
  ('backend-lead', 'Lead back-end'),
  ('security-reviewer', 'Security code reviewer'),
  ('devops-engineer', 'Ingénieur DevOps (CI/CD)'),
  ('software-architect', 'Architecte logiciel'),
  ('database-expert', 'Experte bases de données'),
  ('head-of-product', 'Head of Product'),
  ('product-manager', 'Product Manager'),
  ('product-owner', 'Product Owner'),
  ('ux-ui-designer', 'Designer UX/UI'),
  ('channel-strategist', 'Head of Content'),
  ('trend-scout', 'Veille et idées'),
  ('youtube-scriptwriter', 'Scénariste format long'),
  ('short-form-scriptwriter', 'Scénariste formats courts'),
  ('packaging-expert', 'Packaging et référencement'),
  ('community-manager', 'Community manager'),
  ('editing-assistant', 'Assistant de montage'),
  ('partnerships-manager', 'Partenariats et sponsoring')
  ) AS "c"("profile_id", "role") ON "c"."role" = "a"."role"
  WHERE "a"."kind" = 'hired'
) "ranked"
WHERE "agents"."id" = "ranked"."id" AND "agents"."company_id" = "ranked"."company_id" AND "ranked"."rank" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX "agents_company_profile_unique" ON "agents" USING btree ("company_id","profile_id") WHERE "agents"."profile_id" IS NOT NULL;
