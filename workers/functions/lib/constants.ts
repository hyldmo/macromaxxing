import type { ApiKeyProvider } from '@macromaxxing/db'
import z from 'zod'

export const macroSchema = z.object({
	protein: z.number().describe('Protein in grams per 100g'),
	carbs: z.number().describe('Carbohydrates in grams per 100g'),
	fat: z.number().describe('Fat in grams per 100g'),
	kcal: z.number().describe('Calories per 100g'),
	fiber: z.number().describe('Fiber in grams per 100g')
})

export const unitSchema = z.object({
	name: z.string().describe("Unit name: 'tbsp', 'tsp', 'cup', 'pcs', 'medium', 'large', 'scoop', etc."),
	grams: z
		.number()
		.describe(
			'Edible weight in grams per 1 unit, on the same basis as the per-100g macros — skin, peel, pit, shell, bone and rind excluded (1 pcs avocado ≈ 140g of flesh, not the ~200g whole fruit)'
		),
	isDefault: z.boolean().describe('true for the most natural unit (e.g., "pcs" for eggs, "g" for flour)')
})

export const ingredientAiSchema = z.object({
	protein: z.number().describe('Protein in grams per 100g'),
	carbs: z.number().describe('Carbohydrates in grams per 100g'),
	fat: z.number().describe('Fat in grams per 100g'),
	kcal: z.number().describe('Calories per 100g'),
	fiber: z.number().describe('Fiber in grams per 100g'),
	density: z.number().nullable().describe('g/ml for liquids and powders, null for solid items'),
	units: z.array(unitSchema).describe('Common units for measuring this ingredient with gram equivalents')
})

export const cookedWeightSchema = z.object({
	cookedWeight: z.number().describe('Estimated cooked weight in grams after typical cooking')
})

// Keep the local fallback out of the JSON schema for strict structured outputs.
const recipeMinutes = z.int().nonnegative().nullable().catch(null).meta({ default: undefined })

export const parsedRecipeSchema = z.object({
	name: z.string().describe('Recipe name/title'),
	ingredients: z
		.array(
			z.object({
				name: z
					.string()
					.describe(
						'Ingredient name without preparation descriptors, e.g. "flour", "chicken breast", "garlic cloves"'
					),
				amount: z.number().describe('Numeric amount'),
				unit: z
					.string()
					.describe(
						'Unit: "g", "tbsp", "cup", "pcs", "large", "medium", "small", "ml", "dl", "tsp", "scoop", etc.'
					),
				preparation: z
					.string()
					.nullable()
					.describe(
						'Preparation method stripped from name, e.g. "minced", "finely chopped", "diced". null if none'
					)
			})
		)
		.describe('List of ingredients with amounts'),
	instructions: z.string().describe('Cooking instructions as plain text, preserving step numbering'),
	servings: z.number().nullable().describe('Number of servings/portions, null if not specified'),
	prepMinutes: recipeMinutes.describe('Explicit preparation time in minutes, or null'),
	cookMinutes: recipeMinutes.describe('Explicit cooking time in minutes, or null'),
	// A plain string: strict structured outputs (OpenAI, the ChatGPT plan) reject `format: uri`. Checked after parsing.
	imageUrl: z.string().nullable().describe('Absolute https URL of the main recipe image if visible on the page')
})

export const NO_AI_PROVIDER_MESSAGE = 'No AI provider configured. Set one up in Settings.'

export const MODELS: Record<ApiKeyProvider, string> = {
	gemini: 'gemini-3-flash-preview',
	openai: 'gpt-4o-mini',
	anthropic: 'claude-3-5-haiku-20241022'
}

export const FALLBACK_MODELS: Record<ApiKeyProvider, string[]> = {
	gemini: ['gemini-2.5-flash', 'gemini-2.5-flash-lite-preview', 'gemma-3-27b-it'],
	openai: [],
	anthropic: []
}

export const parsedProductSchema = z.object({
	name: z.string(),
	servingSize: z.number().describe('Serving size in grams (total product weight if single serving)'),
	servings: z.number().nullable().describe('Servings per container, default 1 if not stated'),
	protein: z.number().describe('Protein per serving in grams'),
	carbs: z.number().describe('Carbs per serving in grams'),
	fat: z.number().describe('Fat per serving in grams'),
	kcal: z.number().describe('Calories per serving'),
	fiber: z.number().describe('Fiber per serving in grams')
})

/** One element of a batch lookup; send it through `Output.array`, since strict structured outputs need an object root. */
export const batchIngredientAiSchema = z.object({
	name: z.string().describe('Ingredient name exactly as provided in the input'),
	protein: z.number().describe('Protein in grams per 100g'),
	carbs: z.number().describe('Carbohydrates in grams per 100g'),
	fat: z.number().describe('Fat in grams per 100g'),
	kcal: z.number().describe('Calories per 100g'),
	fiber: z.number().describe('Fiber in grams per 100g'),
	density: z.number().nullable().describe('g/ml for liquids and powders, null for solid items'),
	units: z.array(unitSchema).describe('Common units for measuring this ingredient with gram equivalents')
})

export const RECIPE_AI_PROMPT = `
Parse this recipe into structured data.
Extract the recipe name, all ingredients with numeric amounts and units (use metric where possible: g, ml, dl, tbsp, tsp, cup, pcs, large, medium, small),
cooking instructions as numbered steps, and number of servings.
Convert explicitly stated prep and cook times to whole minutes. Keep zero. Use null for each missing or invalid time.
Never infer times from individual steps or the total time.

For each ingredient, separate the base ingredient name from any preparation method:
- "1 red onion, finely chopped" → name: "Red Onion", amount: 1, unit: "pcs", preparation: "finely chopped"
- "3 garlic cloves, crushed" → name: "Garlic Cloves", amount: 3, unit: "pcs", preparation: "crushed"
- "200g bag of spinach" → name: "Spinach", amount: 200, unit: "g", preparation: null
- "400g sweet potatoes, cut into chunks" → name: "Sweet Potatoes", amount: 400, unit: "g", preparation: "cut into chunks"
Do not include preparation words, serving instructions, or package descriptions in the ingredient name.`

export const generatedInstructionsSchema = z.object({
	instructions: z
		.string()
		.describe('Cooking instructions as a markdown numbered list. Each step on its own line: "1. Step\\n2. Step"')
})

export const GENERATE_INSTRUCTIONS_PROMPT = `Generate cooking instructions for a recipe with the given ingredients.
Return a markdown numbered list with each step on its own line, separated by newlines.
Be concise and practical — focus on the cooking process, not obvious prep like "gather ingredients".
Use metric measurements when referencing ingredient amounts.

Example format:
1. Heat oil in a pan over medium heat.
2. Add onion and cook for 5 minutes.
3. Stir in garlic and cook for 1 minute.`

export const PREMADE_AI_PROMPT = `
Extract product nutrition information from this page.
Return the product name, serving size (total product weight in grams), servings per container, and macros per serving (protein, carbs, fat, kcal, fiber in grams).

IMPORTANT: These are typically premade meals/dishes. If no explicit serving count is stated,
assume the entire product is 1 serving and use the total weight as serving size.
Do NOT default to "per 100g" — use the actual product weight.`
