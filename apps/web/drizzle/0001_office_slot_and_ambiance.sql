-- Emplacement (cellule de l'étage) et ambiance des bureaux (#42).
-- Généré par drizzle-kit, puis complété à la main pour les bureaux EXISTANTS : les colonnes sont
-- ajoutées sans NOT NULL, remplies, puis passées NOT NULL (sinon l'ajout échouerait sur une base
-- qui contient déjà des bureaux). Le snapshot drizzle (meta/0001_snapshot.json) décrit le schéma FINAL,
-- identique à `schema.ts` : il ignore ces étapes intermédiaires, ajoutées à la main ici.
ALTER TABLE "offices" ADD COLUMN "slot_x" integer;--> statement-breakpoint
ALTER TABLE "offices" ADD COLUMN "slot_y" integer;--> statement-breakpoint
ALTER TABLE "offices" ADD COLUMN "ambiance" text;--> statement-breakpoint
-- Garde-fou : le remplissage ci-dessous ne tient que dans une grille de 51 x 51 = 2 601 cellules.
-- Au-delà, on échoue ici avec un message clair plutôt que sur une contrainte CHECK obscure.
DO $$
BEGIN
	IF (SELECT count(*) FROM "offices") > 2601 THEN
		RAISE EXCEPTION 'Migration 0001 impossible : % bureaux existants, la grille de l''étage (51 x 51) n''en place que 2601 au maximum.', (SELECT count(*) FROM "offices");
	END IF;
END $$;--> statement-breakpoint
-- Remplissage : emplacements contigus par date de création (0,0), (1,0), (2,0)… ; au-delà de 51
-- bureaux, on passe à la rangée suivante (x revient à 0, y + 1) pour rester dans les bornes
-- (|x|, |y| <= 50) et contigu. Ambiance par défaut : parquet clair.
WITH ranked AS (
	SELECT "id", row_number() OVER (ORDER BY "created_at", "id") - 1 AS "rank" FROM "offices"
)
UPDATE "offices"
SET "slot_x" = ranked."rank" % 51,
	"slot_y" = ranked."rank" / 51,
	"ambiance" = 'light_wood'
FROM ranked
WHERE "offices"."id" = ranked."id";--> statement-breakpoint
ALTER TABLE "offices" ALTER COLUMN "slot_x" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "offices" ALTER COLUMN "slot_y" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "offices" ALTER COLUMN "ambiance" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_slot_unique" UNIQUE("slot_x","slot_y");--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_slot_bounds_check" CHECK ("offices"."slot_x" BETWEEN -50 AND 50 AND "offices"."slot_y" BETWEEN -50 AND 50);--> statement-breakpoint
ALTER TABLE "offices" ADD CONSTRAINT "offices_ambiance_check" CHECK ("offices"."ambiance" IN ('light_wood', 'gaming', 'garden', 'carpet'));
