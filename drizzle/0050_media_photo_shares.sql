CREATE TABLE IF NOT EXISTS jac_media_photo_shares (
 id TEXT PRIMARY KEY NOT NULL,
 photo_id TEXT NOT NULL,
 original_revision TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 token_cipher TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_version INTEGER NOT NULL,
 connection_version INTEGER NOT NULL,
 duration_days INTEGER NOT NULL CONSTRAINT jac_media_photo_shares_duration CHECK (duration_days IN (7,30,90)),
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 revoked_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS jac_media_photo_shares_photo ON jac_media_photo_shares(photo_id,original_revision,created_at);
