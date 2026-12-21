ALTER TABLE "routine_skips" DROP CONSTRAINT "routine_skips_reason_check";--> statement-breakpoint
ALTER TABLE "routine_skips" ADD CONSTRAINT "routine_skips_reason_check" CHECK ("routine_skips"."reason" IN ('computer_off', 'previous_running', 'previous_paused', 'assignee_unavailable'));
