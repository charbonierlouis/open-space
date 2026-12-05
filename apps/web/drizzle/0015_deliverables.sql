CREATE TABLE "deliverables" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"agent_id" uuid,
	"office_id" uuid NOT NULL,
	"working_directory" text NOT NULL,
	"path" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"bytes" bigint NOT NULL,
	"origin" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "deliverables_task_path_unique" UNIQUE("task_id","path"),
	CONSTRAINT "deliverables_bytes_check" CHECK ("deliverables"."bytes" >= 0),
	CONSTRAINT "deliverables_kind_check" CHECK ("deliverables"."kind" IN ('html', 'markdown', 'mermaid', 'image', 'csv', 'subtitles', 'pdf', 'json', 'code', 'text', 'other')),
	CONSTRAINT "deliverables_origin_check" CHECK ("deliverables"."origin" IN ('created', 'declared'))
);
--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_company_task_fk" FOREIGN KEY ("company_id","task_id") REFERENCES "public"."tasks"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_company_agent_fk" FOREIGN KEY ("company_id","agent_id") REFERENCES "public"."agents"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_company_office_fk" FOREIGN KEY ("company_id","office_id") REFERENCES "public"."offices"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliverables_company_created_idx" ON "deliverables" USING btree ("company_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "deliverables_office_id_idx" ON "deliverables" USING btree ("office_id");--> statement-breakpoint
CREATE INDEX "deliverables_agent_id_idx" ON "deliverables" USING btree ("agent_id");