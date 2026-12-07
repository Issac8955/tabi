ALTER TABLE "itinerary_items" ADD COLUMN "span_end_day_id" text;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "booking_status" text DEFAULT 'unbooked' NOT NULL;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "is_plan_b" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "local_name" text;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD COLUMN "local_phone" text;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_span_end_day_id_trip_days_id_fk" FOREIGN KEY ("span_end_day_id") REFERENCES "public"."trip_days"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "itinerary_items_day_planb_sort_idx" ON "itinerary_items" USING btree ("trip_day_id","is_plan_b","sort_order");--> statement-breakpoint
CREATE INDEX "itinerary_items_span_end_day_idx" ON "itinerary_items" USING btree ("span_end_day_id") WHERE "itinerary_items"."span_end_day_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_booking_status_check" CHECK ("itinerary_items"."booking_status" IN ('unbooked', 'booked', 'waitlist', 'cancelled'));--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_span_end_day_check" CHECK (("itinerary_items"."span_end_day_id" IS NULL OR ("itinerary_items"."trip_day_id" IS NOT NULL AND "itinerary_items"."span_end_day_id" <> "itinerary_items"."trip_day_id")));--> statement-breakpoint
ALTER TABLE "itinerary_items" ADD CONSTRAINT "itinerary_items_plan_b_consistency" CHECK (NOT ("itinerary_items"."is_plan_b" = true AND ("itinerary_items"."trip_day_id" IS NULL OR "itinerary_items"."span_end_day_id" IS NOT NULL)));