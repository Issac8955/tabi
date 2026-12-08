CREATE TABLE "trip_pins" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"label" text NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_pins_category_check" CHECK ("trip_pins"."category" IN ('hotel', 'station', 'convenience', 'meeting', 'other')),
	CONSTRAINT "trip_pins_lat_range" CHECK ("trip_pins"."lat" >= -90 AND "trip_pins"."lat" <= 90),
	CONSTRAINT "trip_pins_lng_range" CHECK ("trip_pins"."lng" >= -180 AND "trip_pins"."lng" <= 180)
);
--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "transit_meta" jsonb;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "center_lat" double precision;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "center_lng" double precision;--> statement-breakpoint
ALTER TABLE "trip_pins" ADD CONSTRAINT "trip_pins_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_pins_trip_idx" ON "trip_pins" USING btree ("trip_id");--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_center_coords_pair" CHECK (("trips"."center_lat" IS NULL) = ("trips"."center_lng" IS NULL));--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_center_lat_range" CHECK (("trips"."center_lat" IS NULL OR ("trips"."center_lat" >= -90 AND "trips"."center_lat" <= 90)));--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_center_lng_range" CHECK (("trips"."center_lng" IS NULL OR ("trips"."center_lng" >= -180 AND "trips"."center_lng" <= 180)));