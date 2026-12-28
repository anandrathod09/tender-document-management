-- A notification can point at the file it is about (a ready compliance PDF,
-- an uploaded installation document) so it can be downloaded from the bell.
ALTER TABLE `notifications` ADD `file_id` varchar(36);--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Older compliance notices open the compliance section of the tender.
UPDATE `notifications` SET `link` = CONCAT(`link`, '#compliance') WHERE `type` IN ('compliance.ready', 'compliance.failed') AND `link` NOT LIKE '%#%';
