CREATE TABLE IF NOT EXISTS jac_crm_profile_shares (
 id TEXT PRIMARY KEY NOT NULL,
 kind TEXT NOT NULL CONSTRAINT jac_crm_profile_shares_kind CHECK(kind IN ('evento','empresario')),
 record_id TEXT NOT NULL,
 token_hash TEXT UNIQUE NOT NULL,
 token_cipher TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_version INTEGER NOT NULL,
 receipts TEXT NOT NULL DEFAULT '[]',
 duration_days INTEGER NOT NULL CONSTRAINT jac_crm_profile_shares_duration CHECK(duration_days IN (7,30,90)),
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 revoked_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS jac_crm_profile_shares_record
 ON jac_crm_profile_shares(kind,record_id,revoked_at,expires_at);
