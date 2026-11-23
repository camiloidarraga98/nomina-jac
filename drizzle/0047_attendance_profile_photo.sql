ALTER TABLE `jac_attendance_people` ADD `profile_photo` blob;--> statement-breakpoint
ALTER TABLE `jac_attendance_people` ADD `photo_version` integer DEFAULT 0 NOT NULL;