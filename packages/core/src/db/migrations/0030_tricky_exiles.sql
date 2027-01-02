CREATE TABLE "access_passphrases" (
	"generation" integer PRIMARY KEY NOT NULL,
	"salt" text NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_oauth_codes" ADD COLUMN "passphrase_generation" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_oauth_tokens" ADD COLUMN "passphrase_generation" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "web_sessions" ADD COLUMN "passphrase_generation" integer DEFAULT 1 NOT NULL;