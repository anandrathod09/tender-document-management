ALTER TABLE `tenders` ADD `loss_reason` varchar(20);--> statement-breakpoint
ALTER TABLE `tenders` ADD `winner_name` varchar(200);--> statement-breakpoint
ALTER TABLE `tenders` ADD `winning_amount` decimal(15,2);--> statement-breakpoint
ALTER TABLE `tenders` ADD `our_bid_amount` decimal(15,2);