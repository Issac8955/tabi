CREATE TYPE "public"."ticket_type" AS ENUM('flight', 'train', 'lodging', 'attraction', 'insurance', 'other');--> statement-breakpoint
CREATE TYPE "public"."ticket_visibility" AS ENUM('shared', 'private');--> statement-breakpoint
CREATE TABLE "trip_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"itinerary_item_id" text,
	"created_by_user_id" text NOT NULL,
	"ticket_type" "ticket_type" DEFAULT 'other' NOT NULL,
	"visibility" "ticket_visibility" DEFAULT 'shared' NOT NULL,
	"title" text NOT NULL,
	"provider" text,
	"booking_reference" text,
	"holder_name" text,
	"event_date" date,
	"event_time" text,
	"seat_or_ref_detail" text,
	"voucher_url" text,
	"qr_payload" text,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_tickets_voucher_url_protocol" CHECK (("trip_tickets"."voucher_url" IS NULL OR "trip_tickets"."voucher_url" ~* '^https?://')),
	CONSTRAINT "trip_tickets_event_time_format" CHECK (("trip_tickets"."event_time" IS NULL OR "trip_tickets"."event_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
);
--> statement-breakpoint
ALTER TABLE "trip_tickets" ADD CONSTRAINT "trip_tickets_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_tickets" ADD CONSTRAINT "trip_tickets_itinerary_item_id_itinerary_items_id_fk" FOREIGN KEY ("itinerary_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_tickets" ADD CONSTRAINT "trip_tickets_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_tickets_trip_date_idx" ON "trip_tickets" USING btree ("trip_id","event_date");--> statement-breakpoint
CREATE INDEX "trip_tickets_itinerary_item_idx" ON "trip_tickets" USING btree ("itinerary_item_id");--> statement-breakpoint
CREATE INDEX "trip_tickets_creator_idx" ON "trip_tickets" USING btree ("created_by_user_id");