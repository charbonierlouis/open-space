-- Catalogue d'outils et accès en cascade entreprise -> bureau -> agent (#116). Généré par drizzle-kit.
-- Aucun champ secret : un outil ne porte que sa commande, son URL ou son chemin. Les bureaux et agents
-- existants prennent le défaut `{"mode":"inherit"}` (tous les outils du niveau supérieur) : comme
-- aucun outil n'existe encore, rien ne change.
CREATE TABLE "company_tools" (
	"company_id" uuid NOT NULL,
	"id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"transport" text,
	"url" text,
	"command" text,
	"path" text,
	CONSTRAINT "company_tools_company_id_id_pk" PRIMARY KEY("company_id","id"),
	CONSTRAINT "company_tools_kind_check" CHECK ("company_tools"."kind" IN ('connector', 'plugin', 'browser')),
	CONSTRAINT "company_tools_transport_check" CHECK ("company_tools"."transport" IS NULL OR "company_tools"."transport" IN ('stdio', 'http', 'sse'))
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "tool_access" jsonb DEFAULT '{"mode":"inherit"}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "offices" ADD COLUMN "tool_access" jsonb DEFAULT '{"mode":"inherit"}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "company_tools" ADD CONSTRAINT "company_tools_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;