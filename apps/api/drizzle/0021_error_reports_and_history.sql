CREATE TABLE `error_reports` (
	`id` varchar(36) NOT NULL,
	`fingerprint` varchar(64) NOT NULL,
	`source` enum('request','job','scheduler','process') NOT NULL,
	`where_label` varchar(300) NOT NULL,
	`organization_id` varchar(36),
	`name` varchar(100) NOT NULL,
	`message` varchar(1000) NOT NULL,
	`stack` text,
	`context` json,
	`version` varchar(40) NOT NULL,
	`count` int NOT NULL DEFAULT 1,
	`first_seen_at` datetime(3) NOT NULL,
	`last_seen_at` datetime(3) NOT NULL,
	`alerted_at` datetime(3),
	`resolved_at` datetime(3),
	CONSTRAINT `error_reports_id` PRIMARY KEY(`id`),
	CONSTRAINT `error_reports_fingerprint_unique` UNIQUE(`fingerprint`)
);
--> statement-breakpoint
ALTER TABLE `error_reports` ADD CONSTRAINT `error_reports_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `error_reports_last_seen_idx` ON `error_reports` (`resolved_at`,`last_seen_at`);--> statement-breakpoint
CREATE INDEX `tender_stage_history_org_created_idx` ON `tender_stage_history` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ticket_updates_org_created_idx` ON `ticket_updates` (`organization_id`,`created_at`);