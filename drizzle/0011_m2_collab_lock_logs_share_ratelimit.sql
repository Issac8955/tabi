CREATE TABLE "rate_limit_entries" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"window_reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trip_activity_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"actor_user_id" text,
	"action_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_summary" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_activity_logs_entity_type_check" CHECK ("trip_activity_logs"."entity_type" IN ('trip', 'item', 'ticket', 'expense', 'settlement', 'packing', 'shopping', 'member', 'share'))
);
--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD COLUMN "password_hash" text;--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD COLUMN "default_view_mode" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD COLUMN "show_shared_tickets" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_activity_logs" ADD CONSTRAINT "trip_activity_logs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_activity_logs" ADD CONSTRAINT "trip_activity_logs_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rate_limit_entries_window_reset_idx" ON "rate_limit_entries" USING btree ("window_reset_at");--> statement-breakpoint
CREATE INDEX "trip_activity_logs_trip_created_idx" ON "trip_activity_logs" USING btree ("trip_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_version_positive_check" CHECK ("itinerary_items"."version" >= 1);--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD CONSTRAINT "trip_public_shares_default_view_mode_check" CHECK ("trip_public_shares"."default_view_mode" IN ('standard', 'companion'));--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_version_positive_check" CHECK ("trips"."version" >= 1);