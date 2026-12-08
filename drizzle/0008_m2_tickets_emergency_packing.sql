CREATE TABLE "packing_items" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"scope" text DEFAULT 'shared' NOT NULL,
	"owner_user_id" text NOT NULL,
	"assignee_user_id" text,
	"category" text DEFAULT 'general' NOT NULL,
	"title" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"is_checked" boolean DEFAULT false NOT NULL,
	"is_todo" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "packing_items_scope_check" CHECK ("packing_items"."scope" IN ('personal', 'shared')),
	CONSTRAINT "packing_items_category_check" CHECK ("packing_items"."category" IN ('clothing', 'electronics', 'documents', 'medicine', 'toiletries', 'gear', 'general')),
	CONSTRAINT "packing_items_quantity_check" CHECK ("packing_items"."quantity" >= 1)
);
--> statement-breakpoint
ALTER TABLE "trip_tickets" ADD COLUMN "barcode_format" text DEFAULT 'qr' NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_tickets" ADD COLUMN "structured_meta" jsonb;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "emergency_info" jsonb;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "quick_links" jsonb;--> statement-breakpoint
ALTER TABLE "packing_items" ADD CONSTRAINT "packing_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packing_items" ADD CONSTRAINT "packing_items_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packing_items" ADD CONSTRAINT "packing_items_assignee_user_id_user_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "packing_items_trip_scope_owner_idx" ON "packing_items" USING btree ("trip_id","scope","owner_user_id");--> statement-breakpoint
CREATE INDEX "packing_items_trip_todo_idx" ON "packing_items" USING btree ("trip_id","is_todo");--> statement-breakpoint
ALTER TABLE "trip_tickets" ADD CONSTRAINT "trip_tickets_barcode_format_check" CHECK ("trip_tickets"."barcode_format" IN ('qr', 'code128', 'aztec', 'pdf417'));