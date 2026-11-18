CREATE TABLE `agencies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`website` text,
	`email` text,
	`email_verified` integer DEFAULT false NOT NULL,
	`phone` text,
	`contact_form_url` text,
	`is_sample` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `contact_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` integer,
	`agency_id` integer,
	`status` text NOT NULL,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agency_id`) REFERENCES `agencies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `listing_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` integer NOT NULL,
	`kind` text NOT NULL,
	`field` text,
	`old_value` text,
	`new_value` text,
	`changed_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `listings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`is_sample` integer DEFAULT false NOT NULL,
	`source_id` integer,
	`agency_id` integer,
	`external_id` text,
	`canonical_url` text,
	`title` text NOT NULL,
	`development_name` text,
	`unit` text,
	`address_line` text,
	`neighbourhood` text,
	`city` text,
	`eircode` text,
	`lat` real,
	`lng` real,
	`geo_status` text DEFAULT 'unverified' NOT NULL,
	`commute_minutes` integer,
	`commute_provider` text,
	`property_type` text NOT NULL,
	`shared_facilities` integer,
	`bedrooms` integer,
	`bathrooms` integer,
	`area_sqm` real,
	`price_monthly` integer,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`price_raw` text,
	`deposit` integer,
	`furnished` integer,
	`available_from` text,
	`availability_status` text DEFAULT 'unknown' NOT NULL,
	`pet_policy` text DEFAULT 'not_stated' NOT NULL,
	`pet_evidence` text,
	`financial_requirements` text,
	`description` text,
	`published_at` text,
	`first_seen_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_checked_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`user_status` text DEFAULT 'none' NOT NULL,
	`contact_status` text DEFAULT 'not_contacted' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`agency_id`) REFERENCES `agencies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listings_source_external_idx` ON `listings` (`source_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `listings_price_idx` ON `listings` (`price_monthly`);--> statement-breakpoint
CREATE INDEX `listings_neighbourhood_idx` ON `listings` (`neighbourhood`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` integer NOT NULL,
	`url` text NOT NULL,
	`source_page_url` text,
	`room` text DEFAULT 'unknown' NOT NULL,
	`is_illustrative` integer DEFAULT false NOT NULL,
	`is_model_unit` integer DEFAULT false NOT NULL,
	`embed_allowed` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`base_url` text,
	`access_status` text DEFAULT 'unknown' NOT NULL,
	`access_notes` text,
	`enabled` integer DEFAULT true NOT NULL,
	`last_run_at` text,
	`last_run_status` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_key_unique` ON `sources` (`key`);