CREATE TABLE `jac_siigo_connection` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`checked_at` integer NOT NULL,
	`next_check` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jac_siigo_links` (
	`id` text PRIMARY KEY NOT NULL,
	`show_id` text NOT NULL,
	`kind` text NOT NULL,
	`document_id` text NOT NULL,
	`invoice_id` text DEFAULT '' NOT NULL,
	`snapshot` text NOT NULL,
	`bank_payment_id` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`linked_by` text NOT NULL,
	`linked_at` text NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` text NOT NULL,
	`removed` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jac_siigo_show` ON `jac_siigo_links` (`show_id`,`removed`,`kind`);--> statement-breakpoint
CREATE UNIQUE INDEX `jac_siigo_document_part` ON `jac_siigo_links` (`kind`,`document_id`,`invoice_id`) WHERE "jac_siigo_links"."removed"=0;