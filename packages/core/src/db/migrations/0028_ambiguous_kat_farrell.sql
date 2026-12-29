CREATE TABLE "party_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"joined_on" date,
	"left_on" date,
	"left_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_memberships_dates_check" CHECK ("party_memberships"."left_on" >= "party_memberships"."joined_on")
);
--> statement-breakpoint
ALTER TABLE "party_memberships" ADD CONSTRAINT "party_memberships_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "party_memberships" ADD CONSTRAINT "party_memberships_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "party_memberships_campaign_id_idx" ON "party_memberships" USING btree ("campaign_id");--> statement-breakpoint
CREATE UNIQUE INDEX "party_memberships_open_entity_unique" ON "party_memberships" USING btree ("entity_id") WHERE "party_memberships"."left_on" IS NULL;--> statement-breakpoint
-- Backfill (G-044): PCs that predate this table are in the party from an unrecorded day.
INSERT INTO "party_memberships" ("campaign_id", "entity_id")
SELECT "campaign_id", "id" FROM "entities" WHERE "type" = 'pc' AND "status" = 'active';
