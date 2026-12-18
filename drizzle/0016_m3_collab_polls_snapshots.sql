CREATE TABLE "itinerary_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"itinerary_item_id" text NOT NULL,
	"author_id" text NOT NULL,
	"content" text NOT NULL,
	"mentioned_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "itinerary_comments_content_length_check" CHECK (char_length("itinerary_comments"."content") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE TABLE "trip_day_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"day_key" text NOT NULL,
	"label" text,
	"snapshot_data" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_day_snapshots_label_length_check" CHECK (("trip_day_snapshots"."label" IS NULL OR char_length("trip_day_snapshots"."label") <= 120))
);
--> statement-breakpoint
CREATE TABLE "trip_poll_options" (
	"id" text PRIMARY KEY NOT NULL,
	"poll_id" text NOT NULL,
	"title" text NOT NULL,
	"note" text,
	"wishlist_item_id" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "trip_poll_options_title_length_check" CHECK (char_length("trip_poll_options"."title") BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "trip_poll_votes" (
	"id" text PRIMARY KEY NOT NULL,
	"poll_id" text NOT NULL,
	"option_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trip_polls" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"created_by" text NOT NULL,
	"question" text NOT NULL,
	"allow_multiple" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closes_at" timestamp with time zone,
	"promoted_option_id" text,
	"promoted_item_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_polls_status_check" CHECK ("trip_polls"."status" IN ('open', 'closed', 'resolved')),
	CONSTRAINT "trip_polls_question_length_check" CHECK (char_length("trip_polls"."question") BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "packing_items" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "itinerary_comments" ADD CONSTRAINT "itinerary_comments_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_comments" ADD CONSTRAINT "itinerary_comments_itinerary_item_id_itinerary_items_id_fk" FOREIGN KEY ("itinerary_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_comments" ADD CONSTRAINT "itinerary_comments_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_day_snapshots" ADD CONSTRAINT "trip_day_snapshots_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_day_snapshots" ADD CONSTRAINT "trip_day_snapshots_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_poll_options" ADD CONSTRAINT "trip_poll_options_poll_id_trip_polls_id_fk" FOREIGN KEY ("poll_id") REFERENCES "public"."trip_polls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_poll_options" ADD CONSTRAINT "trip_poll_options_wishlist_item_id_itinerary_items_id_fk" FOREIGN KEY ("wishlist_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_poll_votes" ADD CONSTRAINT "trip_poll_votes_poll_id_trip_polls_id_fk" FOREIGN KEY ("poll_id") REFERENCES "public"."trip_polls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_poll_votes" ADD CONSTRAINT "trip_poll_votes_option_id_trip_poll_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."trip_poll_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_poll_votes" ADD CONSTRAINT "trip_poll_votes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_polls" ADD CONSTRAINT "trip_polls_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_polls" ADD CONSTRAINT "trip_polls_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_polls" ADD CONSTRAINT "trip_polls_promoted_item_id_itinerary_items_id_fk" FOREIGN KEY ("promoted_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "itinerary_comments_trip_idx" ON "itinerary_comments" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "itinerary_comments_item_created_idx" ON "itinerary_comments" USING btree ("itinerary_item_id","created_at");--> statement-breakpoint
CREATE INDEX "itinerary_comments_author_idx" ON "itinerary_comments" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "trip_day_snapshots_trip_day_created_idx" ON "trip_day_snapshots" USING btree ("trip_id","day_key","created_at");--> statement-breakpoint
CREATE INDEX "trip_poll_options_poll_idx" ON "trip_poll_options" USING btree ("poll_id","sort_order");--> statement-breakpoint
CREATE INDEX "trip_poll_votes_poll_idx" ON "trip_poll_votes" USING btree ("poll_id");--> statement-breakpoint
CREATE INDEX "trip_poll_votes_option_idx" ON "trip_poll_votes" USING btree ("option_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_poll_votes_unique" ON "trip_poll_votes" USING btree ("poll_id","option_id","user_id");--> statement-breakpoint
CREATE INDEX "trip_polls_trip_created_idx" ON "trip_polls" USING btree ("trip_id","created_at");--> statement-breakpoint
CREATE INDEX "packing_items_assignee_idx" ON "packing_items" USING btree ("assignee_user_id");