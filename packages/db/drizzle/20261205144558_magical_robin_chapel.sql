CREATE TABLE IF NOT EXISTS `chatgpt_connections` (
	`user_id` text PRIMARY KEY NOT NULL,
	`subject` text NOT NULL,
	`email` text,
	`tokens` text NOT NULL,
	`tokens_iv` text NOT NULL,
	`access_token_expires_at` integer NOT NULL,
	`model` text NOT NULL,
	`refresh_locked_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_chatgpt_connections_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
);
