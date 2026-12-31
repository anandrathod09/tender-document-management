CREATE TABLE `organization_mail` (
	`organization_id` varchar(36) NOT NULL,
	`reply_to` varchar(254),
	`own_enabled` boolean NOT NULL DEFAULT false,
	`smtp_host` varchar(253),
	`smtp_port` int,
	`smtp_secure` boolean NOT NULL DEFAULT false,
	`smtp_user` varchar(254),
	`smtp_password` text,
	`from_email` varchar(254),
	`verified_at` datetime(3),
	`last_error` varchar(500),
	`last_error_at` datetime(3),
	`error_notified_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `organization_mail_organization_id` PRIMARY KEY(`organization_id`)
);
--> statement-breakpoint
ALTER TABLE `organization_mail` ADD CONSTRAINT `organization_mail_organization_id_organizations_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON DELETE no action ON UPDATE no action;