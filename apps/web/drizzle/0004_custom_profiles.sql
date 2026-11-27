CREATE TABLE "custom_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"job_title" text NOT NULL,
	"instructions" text NOT NULL,
	"capabilities" text[] NOT NULL,
	"speed" text NOT NULL,
	"color" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "custom_profiles_speed_check" CHECK ("custom_profiles"."speed" IN ('fast', 'balanced', 'capable'))
);
