CREATE TABLE "break_rooms" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"slot_x" integer NOT NULL,
	"slot_y" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "break_rooms_slot_bounds_check" CHECK ("break_rooms"."slot_x" BETWEEN -50 AND 50 AND "break_rooms"."slot_y" BETWEEN -50 AND 50)
);
--> statement-breakpoint
ALTER TABLE "break_rooms" ADD CONSTRAINT "break_rooms_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict ON UPDATE no action;