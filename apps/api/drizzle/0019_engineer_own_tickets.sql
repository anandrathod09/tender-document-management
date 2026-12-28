-- Engineers now work only on the service tickets assigned to them (ticket.own)
-- instead of handling every ticket (ticket.manage). Closing and reassigning
-- stay with admins.
UPDATE `roles` SET `permissions` = JSON_REMOVE(`permissions`, JSON_UNQUOTE(JSON_SEARCH(`permissions`, 'one', 'ticket.manage'))) WHERE `key` = 'engineer' AND JSON_CONTAINS(`permissions`, '"ticket.manage"');
--> statement-breakpoint
UPDATE `roles` SET `permissions` = JSON_ARRAY_APPEND(`permissions`, '$', 'ticket.own') WHERE `key` = 'engineer' AND NOT JSON_CONTAINS(`permissions`, '"ticket.own"');
