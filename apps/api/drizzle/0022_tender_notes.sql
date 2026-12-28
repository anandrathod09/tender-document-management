CREATE TABLE `tender_notes` (
	`id` varchar(36) NOT NULL,
	`organization_id` varchar(36) NOT NULL,
	`tender_id` varchar(36) NOT NULL,
	`author_id` varchar(36),
	`body` text NOT NULL,
	`mentions` json NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`edited_at` datetime(3),
	CONSTRAINT `tender_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `tender_notes` ADD CONSTRAINT `tender_notes_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tender_notes` ADD CONSTRAINT `tender_notes_tender_id_tenders_id_fk` FOREIGN KEY (`tender_id`) REFERENCES `tenders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tender_notes` ADD CONSTRAINT `tender_notes_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `tender_notes_tender_idx` ON `tender_notes` (`organization_id`,`tender_id`,`created_at`);