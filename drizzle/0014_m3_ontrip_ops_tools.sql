CREATE TABLE "itinerary_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"itinerary_item_id" text NOT NULL,
	"author_id" text NOT NULL,
	"visibility" text DEFAULT 'shared' NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "itinerary_notes_visibility_check" CHECK ("itinerary_notes"."visibility" IN ('shared', 'private')),
	CONSTRAINT "itinerary_notes_content_length_check" CHECK (char_length("itinerary_notes"."content") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "is_time_locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "arrived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "itinerary_notes" ADD CONSTRAINT "itinerary_notes_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_notes" ADD CONSTRAINT "itinerary_notes_itinerary_item_id_itinerary_items_id_fk" FOREIGN KEY ("itinerary_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_notes" ADD CONSTRAINT "itinerary_notes_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "itinerary_notes_trip_idx" ON "itinerary_notes" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "itinerary_notes_item_idx" ON "itinerary_notes" USING btree ("itinerary_item_id");--> statement-breakpoint
CREATE INDEX "itinerary_notes_author_idx" ON "itinerary_notes" USING btree ("author_id");