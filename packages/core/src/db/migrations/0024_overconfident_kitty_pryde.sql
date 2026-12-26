CREATE TABLE "stat_block_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"html" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "stat_block_template_id" uuid;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_stat_block_template_id_stat_block_templates_id_fk" FOREIGN KEY ("stat_block_template_id") REFERENCES "public"."stat_block_templates"("id") ON DELETE no action ON UPDATE no action;