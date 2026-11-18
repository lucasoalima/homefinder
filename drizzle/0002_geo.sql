ALTER TABLE `listings` ADD `commute_summary` text;--> statement-breakpoint
ALTER TABLE `listings` ADD `commute_checked_at` text;--> statement-breakpoint
ALTER TABLE `listings` ADD `geo_source` text;--> statement-breakpoint
ALTER TABLE `listings` ADD `nearest_rail_name` text;--> statement-breakpoint
ALTER TABLE `listings` ADD `nearest_rail_meters` integer;--> statement-breakpoint
ALTER TABLE `listings` ADD `bus_stops_within_400m` integer;