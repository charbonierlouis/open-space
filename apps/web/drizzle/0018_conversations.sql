CREATE TABLE "conversation_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"author" text NOT NULL,
	"content" text NOT NULL,
	"proposal" jsonb,
	"request_id" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "conversation_messages_conversation_seq_unique" UNIQUE("conversation_id","seq"),
	CONSTRAINT "conversation_messages_conversation_request_unique" UNIQUE("conversation_id","request_id"),
	CONSTRAINT "conversation_messages_seq_check" CHECK ("conversation_messages"."seq" >= 1),
	CONSTRAINT "conversation_messages_author_check" CHECK ("conversation_messages"."author" IN ('user', 'ceo')),
	CONSTRAINT "conversation_messages_proposal_check" CHECK ("conversation_messages"."proposal" IS NULL OR "conversation_messages"."author" = 'ceo')
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"ended_at" timestamp with time zone,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"last_read_seq" integer DEFAULT 0 NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"summarized_through" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "conversations_company_id_id_unique" UNIQUE("company_id","id"),
	CONSTRAINT "conversations_seq_check" CHECK ("conversations"."last_seq" >= 0 AND "conversations"."last_read_seq" BETWEEN 0 AND "conversations"."last_seq" AND "conversations"."summarized_through" BETWEEN 0 AND "conversations"."last_seq")
);
--> statement-breakpoint
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_company_conversation_fk" FOREIGN KEY ("company_id","conversation_id") REFERENCES "public"."conversations"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_messages_company_id_idx" ON "conversation_messages" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_one_active" ON "conversations" USING btree ("company_id") WHERE "conversations"."ended_at" IS NULL;