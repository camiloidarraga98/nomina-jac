import {sql} from 'drizzle-orm';
import {index, integer, sqliteTable, text, uniqueIndex} from 'drizzle-orm/sqlite-core';

export const siigoLinks = sqliteTable('jac_siigo_links', {
  id: text('id').primaryKey().notNull(),
  show: text('show_id').notNull(),
  kind: text('kind').notNull(),
  document: text('document_id').notNull(),
  invoice: text('invoice_id').notNull().default(''),
  snapshot: text('snapshot').notNull(),
  bank: text('bank_payment_id').notNull().default(''),
  version: integer('version').notNull().default(1),
  linkedBy: text('linked_by').notNull(),
  linkedAt: text('linked_at').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: text('updated_at').notNull(),
  removed: integer('removed').notNull().default(0),
}, t=>[
  index('jac_siigo_show').on(t.show,t.removed,t.kind),
  uniqueIndex('jac_siigo_document_part').on(t.kind,t.document,t.invoice).where(sql`${t.removed}=0`),
]);

export const siigoConnection = sqliteTable('jac_siigo_connection', {
  id: text('id').primaryKey().notNull(),
  status: text('status').notNull(),
  checkedAt: integer('checked_at').notNull(),
  nextCheck: integer('next_check').notNull(),
});
