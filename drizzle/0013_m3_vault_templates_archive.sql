CREATE TABLE "packing_template_items" (
	"id" text PRIMARY KEY NOT NULL,
	"template_id" text NOT NULL,
	"category" text DEFAULT 'general' NOT NULL,
	"name" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "packing_template_items_category_check" CHECK ("packing_template_items"."category" IN ('clothing', 'electronics', 'documents', 'medicine', 'toiletries', 'gear', 'general')),
	CONSTRAINT "packing_template_items_quantity_check" CHECK ("packing_template_items"."quantity" >= 1)
);
--> statement-breakpoint
CREATE TABLE "packing_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_vault_items" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"category" text NOT NULL,
	"label" text NOT NULL,
	"encrypted_value" text NOT NULL,
	"expires_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_vault_items_category_check" CHECK ("user_vault_items"."category" IN ('loyalty', 'insurance', 'passport_reminder', 'emergency_note')),
	CONSTRAINT "user_vault_items_label_length_check" CHECK (char_length("user_vault_items"."label") <= 100)
);
--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "packing_template_items" ADD CONSTRAINT "packing_template_items_template_id_packing_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."packing_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packing_templates" ADD CONSTRAINT "packing_templates_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_vault_items" ADD CONSTRAINT "user_vault_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "packing_template_items_template_idx" ON "packing_template_items" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "packing_templates_user_idx" ON "packing_templates" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_vault_items_user_idx" ON "user_vault_items" USING btree ("user_id");