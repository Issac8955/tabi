CREATE TABLE "shopping_items" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"owner_user_id" text NOT NULL,
	"scope" text DEFAULT 'personal' NOT NULL,
	"title" text NOT NULL,
	"target_store" text,
	"recipient_name" text,
	"currency" text NOT NULL,
	"budget_minor" bigint,
	"actual_minor" bigint,
	"quantity" integer DEFAULT 1 NOT NULL,
	"tax_free_eligible" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"note" text,
	"linked_expense_id" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_items_linked_expense_id_unique" UNIQUE("linked_expense_id"),
	CONSTRAINT "shopping_items_scope_check" CHECK ("shopping_items"."scope" IN ('personal', 'shared')),
	CONSTRAINT "shopping_items_status_check" CHECK ("shopping_items"."status" IN ('planned', 'purchased', 'skipped')),
	CONSTRAINT "shopping_items_currency_format" CHECK ("shopping_items"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "shopping_items_budget_non_negative" CHECK (("shopping_items"."budget_minor" IS NULL OR "shopping_items"."budget_minor" >= 0)),
	CONSTRAINT "shopping_items_actual_non_negative" CHECK (("shopping_items"."actual_minor" IS NULL OR "shopping_items"."actual_minor" >= 0)),
	CONSTRAINT "shopping_items_quantity_check" CHECK ("shopping_items"."quantity" >= 1)
);
--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_linked_expense_id_trip_expenses_id_fk" FOREIGN KEY ("linked_expense_id") REFERENCES "public"."trip_expenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shopping_items_trip_scope_owner_idx" ON "shopping_items" USING btree ("trip_id","scope","owner_user_id");--> statement-breakpoint
CREATE INDEX "shopping_items_trip_status_idx" ON "shopping_items" USING btree ("trip_id","status");