CREATE TABLE "trip_transit_legs" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"from_item_id" text NOT NULL,
	"to_item_id" text NOT NULL,
	"mode" text DEFAULT 'transit' NOT NULL,
	"line_name" text,
	"platform" text,
	"departure_station" text,
	"departure_station_local" text,
	"arrival_station" text,
	"arrival_station_local" text,
	"planned_departure_time" text,
	"planned_arrival_time" text,
	"backup_departure_time" text,
	"backup_arrival_time" text,
	"estimated_minutes" integer,
	"fare_note" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_transit_legs_distinct_items" CHECK ("trip_transit_legs"."from_item_id" <> "trip_transit_legs"."to_item_id"),
	CONSTRAINT "trip_transit_legs_mode_check" CHECK ("trip_transit_legs"."mode" IN ('walk', 'transit', 'taxi', 'drive', 'shuttle')),
	CONSTRAINT "trip_transit_legs_estimated_minutes_check" CHECK (("trip_transit_legs"."estimated_minutes" IS NULL OR ("trip_transit_legs"."estimated_minutes" > 0 AND "trip_transit_legs"."estimated_minutes" <= 1440))),
	CONSTRAINT "trip_transit_legs_planned_dep_format" CHECK (("trip_transit_legs"."planned_departure_time" IS NULL OR "trip_transit_legs"."planned_departure_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
	CONSTRAINT "trip_transit_legs_planned_arr_format" CHECK (("trip_transit_legs"."planned_arrival_time" IS NULL OR "trip_transit_legs"."planned_arrival_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
	CONSTRAINT "trip_transit_legs_backup_dep_format" CHECK (("trip_transit_legs"."backup_departure_time" IS NULL OR "trip_transit_legs"."backup_departure_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
	CONSTRAINT "trip_transit_legs_backup_arr_format" CHECK (("trip_transit_legs"."backup_arrival_time" IS NULL OR "trip_transit_legs"."backup_arrival_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')),
	CONSTRAINT "trip_transit_legs_line_name_length_check" CHECK (("trip_transit_legs"."line_name" IS NULL OR char_length("trip_transit_legs"."line_name") <= 120)),
	CONSTRAINT "trip_transit_legs_platform_length_check" CHECK (("trip_transit_legs"."platform" IS NULL OR char_length("trip_transit_legs"."platform") <= 60)),
	CONSTRAINT "trip_transit_legs_dep_station_length_check" CHECK (("trip_transit_legs"."departure_station" IS NULL OR char_length("trip_transit_legs"."departure_station") <= 120)),
	CONSTRAINT "trip_transit_legs_dep_station_local_length_check" CHECK (("trip_transit_legs"."departure_station_local" IS NULL OR char_length("trip_transit_legs"."departure_station_local") <= 120)),
	CONSTRAINT "trip_transit_legs_arr_station_length_check" CHECK (("trip_transit_legs"."arrival_station" IS NULL OR char_length("trip_transit_legs"."arrival_station") <= 120)),
	CONSTRAINT "trip_transit_legs_arr_station_local_length_check" CHECK (("trip_transit_legs"."arrival_station_local" IS NULL OR char_length("trip_transit_legs"."arrival_station_local") <= 120)),
	CONSTRAINT "trip_transit_legs_fare_note_length_check" CHECK (("trip_transit_legs"."fare_note" IS NULL OR char_length("trip_transit_legs"."fare_note") <= 100)),
	CONSTRAINT "trip_transit_legs_note_length_check" CHECK (("trip_transit_legs"."note" IS NULL OR char_length("trip_transit_legs"."note") <= 300))
);
--> statement-breakpoint
ALTER TABLE "trip_transit_legs" ADD CONSTRAINT "trip_transit_legs_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_transit_legs" ADD CONSTRAINT "trip_transit_legs_from_item_id_itinerary_items_id_fk" FOREIGN KEY ("from_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_transit_legs" ADD CONSTRAINT "trip_transit_legs_to_item_id_itinerary_items_id_fk" FOREIGN KEY ("to_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_transit_legs_trip_idx" ON "trip_transit_legs" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "trip_transit_legs_from_item_idx" ON "trip_transit_legs" USING btree ("from_item_id");--> statement-breakpoint
CREATE INDEX "trip_transit_legs_to_item_idx" ON "trip_transit_legs" USING btree ("to_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_transit_legs_trip_from_to_unique" ON "trip_transit_legs" USING btree ("trip_id","from_item_id","to_item_id");