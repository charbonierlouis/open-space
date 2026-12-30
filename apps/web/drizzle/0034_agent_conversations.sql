CREATE TABLE "agent_conversation_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"author" text NOT NULL,
	"content" text NOT NULL,
	"request_id" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_conversation_messages_seq_unique" UNIQUE("conversation_id","seq"),
	CONSTRAINT "agent_conversation_messages_request_unique" UNIQUE("conversation_id","request_id"),
	CONSTRAINT "agent_conversation_messages_seq_check" CHECK ("agent_conversation_messages"."seq" >= 1),
	CONSTRAINT "agent_conversation_messages_author_check" CHECK ("agent_conversation_messages"."author" IN ('user', 'agent'))
);
--> statement-breakpoint
CREATE TABLE "agent_conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"ended_at" timestamp with time zone,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"summarized_through" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_conversations_company_id_id_unique" UNIQUE("company_id","id"),
	CONSTRAINT "agent_conversations_seq_check" CHECK ("agent_conversations"."last_seq" >= 0 AND "agent_conversations"."summarized_through" BETWEEN 0 AND "agent_conversations"."last_seq")
);
--> statement-breakpoint
ALTER TABLE "agent_conversation_messages" ADD CONSTRAINT "agent_conversation_messages_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversation_messages" ADD CONSTRAINT "agent_conversation_messages_company_conversation_fk" FOREIGN KEY ("company_id","conversation_id") REFERENCES "public"."agent_conversations"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_company_agent_fk" FOREIGN KEY ("company_id","agent_id") REFERENCES "public"."agents"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_conversation_messages_company_id_idx" ON "agent_conversation_messages" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_conversations_one_active" ON "agent_conversations" USING btree ("company_id","agent_id") WHERE "agent_conversations"."ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX "agent_conversations_agent_idx" ON "agent_conversations" USING btree ("company_id","agent_id","created_at");