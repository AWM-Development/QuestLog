CREATE TABLE "rule_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_set_id" uuid NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"other_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"text" text NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"embedding" vector(1024),
	"content_hash" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_entries_rule_set_id_key_unique" UNIQUE("rule_set_id","key")
);
--> statement-breakpoint
CREATE TABLE "rule_entry_links" (
	"from_entry_id" uuid NOT NULL,
	"to_entry_id" uuid NOT NULL,
	CONSTRAINT "rule_entry_links_from_entry_id_to_entry_id_pk" PRIMARY KEY("from_entry_id","to_entry_id")
);
--> statement-breakpoint
CREATE TABLE "rule_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"game_system" text,
	"edition" text,
	"credit_text" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_sets_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "rule_entries" ADD CONSTRAINT "rule_entries_rule_set_id_rule_sets_id_fk" FOREIGN KEY ("rule_set_id") REFERENCES "public"."rule_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_entry_links" ADD CONSTRAINT "rule_entry_links_from_entry_id_rule_entries_id_fk" FOREIGN KEY ("from_entry_id") REFERENCES "public"."rule_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_entry_links" ADD CONSTRAINT "rule_entry_links_to_entry_id_rule_entries_id_fk" FOREIGN KEY ("to_entry_id") REFERENCES "public"."rule_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rule_entries_name_trgm_idx" ON "rule_entries" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "rule_entries_text_trgm_idx" ON "rule_entries" USING gin ("text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "rule_entries_embedding_hnsw_idx" ON "rule_entries" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "rule_entry_links_to_entry_id_idx" ON "rule_entry_links" USING btree ("to_entry_id");--> statement-breakpoint
INSERT INTO "rule_sets" ("key", "name", "kind") VALUES ('homebrew', 'Homebrew', 'homebrew');
