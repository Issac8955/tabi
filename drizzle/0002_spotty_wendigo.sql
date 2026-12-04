CREATE TABLE "itinerary_item_votes" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"item_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "itinerary_item_votes" ADD CONSTRAINT "itinerary_item_votes_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_item_votes" ADD CONSTRAINT "itinerary_item_votes_item_id_itinerary_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_item_votes" ADD CONSTRAINT "itinerary_item_votes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "itinerary_item_votes_item_user_unique" ON "itinerary_item_votes" USING btree ("item_id","user_id");--> statement-breakpoint
CREATE INDEX "itinerary_item_votes_trip_idx" ON "itinerary_item_votes" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "itinerary_item_votes_item_idx" ON "itinerary_item_votes" USING btree ("item_id");