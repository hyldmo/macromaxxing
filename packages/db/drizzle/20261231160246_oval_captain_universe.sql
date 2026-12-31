CREATE TABLE IF NOT EXISTS `recipe_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`recipe_id` text NOT NULL,
	`name` text NOT NULL,
	`instructions` text,
	`sort_order` integer NOT NULL,
	CONSTRAINT `fk_recipe_sections_recipe_id_recipes_id_fk` FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `recipe_ingredients` ADD `section_id` text REFERENCES recipe_sections(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `recipes` ADD `prep_minutes` integer;--> statement-breakpoint
ALTER TABLE `recipes` ADD `cook_minutes` integer;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recipe_sections_recipe_id_idx` ON `recipe_sections` (`recipe_id`);
