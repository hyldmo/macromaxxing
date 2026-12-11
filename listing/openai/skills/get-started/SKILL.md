---
name: get-started
description: Set up Macromaxxing in a new chat: check the signed-in account, read today's summary and macro targets, and find the right tools for recipes, meal logging, and workouts.
---

# Get started with Macromaxxing

Macromaxxing tracks recipe macros per portion, weekly meal plans, and strength training. Work only with the signed-in account's data (plus public recipes and ingredients).

## First calls

1. Call `dashboard_summary` for today's meals, recent sessions, and macro progress.
2. Call `settings_getTargets` for the daily kcal budget and protein, carbs, fat, and fiber floors.
3. If a read comes back empty, say the account has no data for it yet instead of inventing values.

## Recipes and ingredients

- Search before creating: `recipe_search` finds recipes by name with per-portion macros; `ingredient_list` lists library ingredients with their measurement units.
- Log pieces with `mealPlan_logMeal` as `amount` + `unit` (for example `0.5 pcs`) so the server resolves grams against the ingredient's own units.
- `ai_lookup` and `ingredient_findOrCreate` fetch nutrition from USDA or an AI provider. `ai_parseRecipe` parses a URL or pasted recipe text.

## Workouts

- Call `workout_guide` before designing or changing exercises, templates, or programs.
- `workout_listWorkouts` and `workout_getWorkout` read templates; `workout_programMuscleLoad` and `workout_exerciseHistory` summarize volume and progression.
- Log sets with `workout_addSet` in an open session; complete the session with `workout_completeSession` when training ends.

## Writes and deletes

- Create and update tools change the signed-in user's own records. Confirm the target record with the user before a write when the request is ambiguous.
- Tools named `delete_*` or `remove_*` permanently delete what they name. Confirm with the user first, and never bulk-delete an account's data in one step.
