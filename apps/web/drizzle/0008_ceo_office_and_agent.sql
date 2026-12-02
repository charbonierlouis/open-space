-- Bureau et agent CEO obligatoires dans chaque entreprise (#87). Généré par drizzle-kit (colonnes
-- `kind`, contraintes CHECK, index partiels), puis RETOUCHÉ À LA MAIN : la reprise des données
-- (ajout du bureau du CEO et du CEO aux entreprises existantes) est insérée entre les contraintes et
-- les index d'unicité. Tout est dans une transaction : si une entreprise ne peut pas recevoir son
-- bureau, rien n'est modifié.
--
-- Emplacement réservé : le MÊME que pour une création sans demande (`chooseSlot` / `freeSlots` du
-- domaine), c'est-à-dire le premier emplacement libre voisin d'un bureau existant, classé par
-- distance de Manhattan à l'origine, puis y, puis x ; l'origine (0, 0) si l'entreprise n'a aucun
-- bureau. Il est libre (aucune collision avec `offices_slot_unique`), dans les bornes de l'étage
-- (-50 à 50) et voisin d'une pièce (règle d'emplacement de #43) ; ensuite, la ligne du CEO occupe la
-- cellule : aucun autre bureau ne peut la prendre. Le bureau est daté de l'entreprise
-- (`created_at` de l'entreprise) : premier dans l'ordre de création pour une entreprise de compte,
-- mais pas pour l'entreprise héritée (migration 0005), dont la date est celle de cette migration,
-- postérieure à ses bureaux : son bureau du CEO vient alors après eux dans cet ordre (l'ordre de
-- création n'a aucune incidence sur l'emplacement). Sans projet (dossier vide), 6 postes, ambiance
-- `carpet` (fixe) ; l'agent CEO n'a aucun outil.
ALTER TABLE "agents" ADD COLUMN "kind" text DEFAULT 'hired' NOT NULL;--> statement-breakpoint
ALTER TABLE "offices" ADD COLUMN "kind" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_kind_check" CHECK ("agents"."kind" IN ('hired', 'ceo'));--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_kind_check" CHECK ("offices"."kind" IN ('standard', 'ceo'));--> statement-breakpoint
INSERT INTO "offices" ("id", "company_id", "kind", "name", "working_directory", "seats", "slot_x", "slot_y", "ambiance", "created_at", "updated_at")
SELECT gen_random_uuid(), c."id", 'ceo', 'Bureau du CEO', '', 6, s."x", s."y", 'carpet', c."created_at", c."created_at"
FROM "companies" c
CROSS JOIN LATERAL (
	SELECT cand."x", cand."y" FROM (
		SELECT 0 AS "x", 0 AS "y"
		WHERE NOT EXISTS (SELECT 1 FROM "offices" o WHERE o."company_id" = c."id")
		UNION
		SELECT o."slot_x" + d."dx", o."slot_y" + d."dy"
		FROM "offices" o
		CROSS JOIN (VALUES (0, -1), (-1, 0), (1, 0), (0, 1)) AS d("dx", "dy")
		WHERE o."company_id" = c."id"
	) AS cand("x", "y")
	WHERE cand."x" BETWEEN -50 AND 50 AND cand."y" BETWEEN -50 AND 50
		AND NOT EXISTS (
			SELECT 1 FROM "offices" taken
			WHERE taken."company_id" = c."id" AND taken."slot_x" = cand."x" AND taken."slot_y" = cand."y"
		)
	ORDER BY abs(cand."x") + abs(cand."y"), cand."y", cand."x"
	LIMIT 1
) AS s;--> statement-breakpoint
DO $$
DECLARE
	missing integer;
BEGIN
	SELECT count(*) INTO missing FROM "companies" c
	WHERE NOT EXISTS (SELECT 1 FROM "offices" o WHERE o."company_id" = c."id" AND o."kind" = 'ceo');
	IF missing > 0 THEN
		RAISE EXCEPTION 'Migration 0008 : % entreprise(s) n''ont aucun emplacement libre pour le bureau du CEO (étage plein) ; libérer un emplacement avant de migrer.', missing;
	END IF;
END $$;--> statement-breakpoint
INSERT INTO "agents" ("id", "company_id", "kind", "name", "role", "system_prompt", "allowed_tools", "tool_approval", "model", "appearance", "office_id", "created_at", "updated_at")
SELECT gen_random_uuid(), o."company_id", 'ceo', 'CEO', 'Directeur général',
	'Tu es le CEO de l''entreprise. Tu ne lis ni ne modifies aucun fichier : tu analyses chaque tâche qu''on te confie et tu décides à quel membre de l''équipe la transmettre, en justifiant ton choix.',
	'{}', 'ask_always', '', '{"color":"#c9a227"}'::jsonb, o."id", o."created_at", o."created_at"
FROM "offices" o
WHERE o."kind" = 'ceo';--> statement-breakpoint
CREATE UNIQUE INDEX "agents_single_ceo" ON "agents" USING btree ("company_id") WHERE "agents"."kind" = 'ceo';--> statement-breakpoint
CREATE UNIQUE INDEX "offices_single_ceo" ON "offices" USING btree ("company_id") WHERE "offices"."kind" = 'ceo';
