CREATE TABLE IF NOT EXISTS jac_crm_contact_share_paths (
 contact_id TEXT PRIMARY KEY NOT NULL,
 slug TEXT NOT NULL UNIQUE,
 share_id TEXT UNIQUE REFERENCES jac_crm_profile_shares(id) ON DELETE SET NULL
);
--> statement-breakpoint
ALTER TABLE jac_crm_profile_shares ADD COLUMN named INTEGER NOT NULL DEFAULT 0 CONSTRAINT jac_crm_profile_shares_named CHECK(named IN (0,1));
