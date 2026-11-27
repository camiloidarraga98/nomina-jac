CREATE TABLE `jac_assistant_codes` (
	`hash` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`challenge` text NOT NULL,
	`scopes` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jac_assistant_codes_expiry` ON `jac_assistant_codes` (`expires_at`);--> statement-breakpoint
CREATE TABLE `jac_assistant_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`user_version` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`scopes` text NOT NULL,
	`redirect_uri` text,
	`browser_origin` text DEFAULT '' NOT NULL,
	`token_hash` text,
	`token_scopes` text DEFAULT '' NOT NULL,
	`token_until` integer DEFAULT 0 NOT NULL,
	`refresh_hash` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	`usage_minute` integer DEFAULT 0 NOT NULL,
	`usage_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jac_assistant_connections_token_hash_unique` ON `jac_assistant_connections` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `jac_assistant_connections_refresh_hash_unique` ON `jac_assistant_connections` (`refresh_hash`);--> statement-breakpoint
CREATE INDEX `jac_assistant_owner` ON `jac_assistant_connections` (`user_id`,`created_at`);