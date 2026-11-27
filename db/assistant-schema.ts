import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const assistantConnections = sqliteTable('jac_assistant_connections', {
  id: text('id').primaryKey().notNull(),
  userId: text('user_id').notNull(),
  userVersion: integer('user_version').notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  scopes: text('scopes').notNull(),
  redirectUri: text('redirect_uri'),
  browserOrigin: text('browser_origin').notNull().default(''),
  tokenHash: text('token_hash').unique(),
  tokenScopes: text('token_scopes').notNull().default(''),
  tokenUntil: integer('token_until').notNull().default(0),
  refreshHash: text('refresh_hash').unique(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  revokedAt: integer('revoked_at'),
  usageMinute: integer('usage_minute').notNull().default(0),
  usageCount: integer('usage_count').notNull().default(0),
}, t => [index('jac_assistant_owner').on(t.userId, t.createdAt)]);

export const assistantCodes = sqliteTable('jac_assistant_codes', {
  hash: text('hash').primaryKey().notNull(),
  clientId: text('client_id').notNull(),
  challenge: text('challenge').notNull(),
  scopes: text('scopes').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, t => [index('jac_assistant_codes_expiry').on(t.expiresAt)]);
