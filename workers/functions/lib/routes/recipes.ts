import {
	calculateRecipeMacros,
	type Recipe,
	type RecipeMacroSource,
	recipeIngredients,
	recipes,
	type TypeIDString,
	zImageSource,
	zodTypeID
} from '@macromaxxing/db'
import { TRPCError } from '@trpc/server'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../db'
import { escapeLikePattern, paginationFields, searchField } from '../list-inputs'
import { protectedProcedure, publicProcedure, router } from '../trpc'

async function assertRecipeOwnership(db: Database, recipeId: TypeIDString<'rcp'>, userId: string) {
	const recipe = await db.query.recipes.findFirst({
		where: { id: recipeId, userId }
	})
	if (!recipe) throw new TRPCError({ code: 'NOT_FOUND' })
	return recipe
}

/** Shared `with` shape for recipe queries that load full ingredient data */
const recipeIngredientsWith = {
	recipeIngredients: {
		with: {
			ingredient: { with: { units: true } },
			subrecipe: { with: { recipeIngredients: { with: { ingredient: true } } } }
		}
	}
} as const

const recipeIngredientsWithOrdered = {
	recipeIngredients: {
		with: {
			ingredient: { with: { units: true } },
			subrecipe: { with: { recipeIngredients: { with: { ingredient: true } } } }
		},
		orderBy: { sortOrder: 'asc' as const }
	}
} as const

// TODO: Replace with drizzle-zod once Buffer type detection is fixed for Cloudflare Workers
// See: https://github.com/drizzle-team/drizzle-orm/pull/5192
const insertRecipeSchema = z.object({
	name: z.string().min(1),
	instructions: z.string().optional(),
	sourceUrl: z.string().url().nullable().optional()
})

const updateRecipeSchema = z.object({
	id: zodTypeID('rcp'),
	name: z.string().min(1).optional(),
	instructions: z.string().nullable().optional(),
	cookedWeight: z.number().positive().nullable().optional(),
	discardedFat: z
		.number()
		.positive()
		.nullable()
		.optional()
		.describe('Grams of rendered fat discarded during cooking (left in the pan) — subtracted from fat and kcal'),
	portionSize: z.number().positive().nullable().optional(),
	isPublic: z.boolean().optional(),
	image: zImageSource.nullable().optional()
})

const addIngredientSchema = z.object({
	recipeId: zodTypeID('rcp'),
	ingredientId: zodTypeID('ing'),
	amountGrams: z.number().positive(),
	displayUnit: z.string().nullable().optional(),
	displayAmount: z.number().positive().nullable().optional(),
	preparation: z.string().nullable().optional()
})

const updateIngredientSchema = z.object({
	id: zodTypeID('rci'),
	amountGrams: z.number().positive().optional(),
	displayUnit: z.string().nullable().optional(),
	displayAmount: z.number().positive().nullable().optional(),
	preparation: z.string().nullable().optional(),
	sortOrder: z.number().int().optional()
})

/**
 * Visibility rule shared by `list` and `search`: everyone's public recipes plus all of your own.
 *
 * There used to be a `type` filter here as well, because a bare ingredient and a packaged product
 * were both stored as recipes and neither belonged in the library. Both are ingredients now, so
 * every row in this table is something the user actually authored.
 */
const visibleRecipes = (userId: string | undefined) =>
	userId ? { OR: [{ isPublic: true }, { userId }] } : { isPublic: true }

/**
 * Word-wise AND, not one match on the whole string, because `fuzzyMatch` (src/lib/fuzzy) gates on
 * exactly that and the recipe-editor picker still ranks with it client-side. A single LIKE would
 * demand the words be contiguous, so "latte protein" would find nothing.
 */
const nameMatchesAllWords = (search: string | undefined) => {
	const terms = search?.split(/\s+/).filter(Boolean) ?? []
	if (!terms.length) return {}
	return {
		RAW: (t: typeof recipes) =>
			sql.join(
				terms.map(
					term => sql`lower(${t.name}) like ${`%${escapeLikePattern(term.toLowerCase())}%`} escape '\\'`
				),
				sql` and `
			)
	}
}

type RecipeWithIngredients = RecipeMacroSource & Pick<Recipe, 'id' | 'name' | 'image' | 'isPublic' | 'userId'>

/** Lean row for `list` and `search`: the portion is priced here, so no ingredient tree ships. */
function toRecipeSummary(recipe: RecipeWithIngredients) {
	const { cookedWeight, portion } = calculateRecipeMacros(recipe)
	return {
		id: recipe.id,
		name: recipe.name,
		image: recipe.image,
		isPublic: recipe.isPublic,
		userId: recipe.userId,
		ingredientCount: recipe.recipeIngredients.length,
		portionSize: recipe.portionSize,
		cookedWeight,
		portionMacros: portion,
		// How many portions a cook-up yields, i.e. what `addToInventory` should pre-fill.
		// A null portionSize means the whole thing is one portion — premades always land here.
		defaultPortions: recipe.portionSize ? Math.round(cookedWeight / recipe.portionSize) : 1
	}
}

const DEFAULT_SEARCH_LIMIT = 20
const DEFAULT_LIST_LIMIT = 50

export const recipesRouter = router({
	/**
	 * Name-matched picker feed. Prod passed 50 recipes in Aug 2026, and the old `list` was capped at
	 * 50, so a recipe outside the 50 most-recently-touched was unfindable in the meal-plan modal no
	 * matter what you typed: the search ran client-side over a page the server had already truncated.
	 * Match in SQL, price the portion here, and leave the ingredients home — `recipe.get` is where
	 * those belong.
	 */
	search: publicProcedure
		.meta({
			description:
				'Search recipes by name, returning per-portion macros only (no nested ingredients). Use this to find a recipe to log or plan; use recipe.get for its ingredients. Every whitespace-separated word must appear in the name, in any order. Filters: search, limit/offset.'
		})
		.input(z.object({ search: searchField, ...paginationFields }).optional())
		.query(async ({ ctx, input }) => {
			const rows = await ctx.db.query.recipes.findMany({
				where: { ...visibleRecipes(ctx.user?.id), ...nameMatchesAllWords(input?.search) },
				with: recipeIngredientsWith,
				orderBy: { updatedAt: 'desc' },
				limit: input?.limit ?? DEFAULT_SEARCH_LIMIT,
				offset: input?.offset ?? 0
			})
			return rows.map(toRecipeSummary)
		}),

	/**
	 * The library page, one page at a time. Recent and name sort in SQL and load one page. A macro
	 * sort has no column to order by (the portion is priced from the ingredient tree), so it loads
	 * every match, prices and sorts them all, then slices — a page of a per-page sort would rank
	 * only the rows that happened to load.
	 */
	list: publicProcedure
		.meta({
			description:
				'List recipes (your own plus public ones) with per-portion macros, one page at a time. Filters: search (every whitespace-separated word must appear in the name), mine (only your own), sort (recent = newest first, name = A-Z, or a per-portion macro = highest first), limit. Pass nextCursor back as cursor for the next page; null means no more. mineCount is how many recipes you own. Use recipe.get for ingredients.'
		})
		.input(
			z
				.object({
					search: searchField,
					mine: z.boolean().optional(),
					sort: z.enum(['recent', 'name', 'protein', 'carbs', 'fat', 'kcal', 'fiber']).optional(),
					limit: paginationFields.limit,
					// Nullable because tRPC sends `cursor: null` for an infinite query's first page.
					cursor: z.number().int().min(0).nullish()
				})
				.optional()
		)
		.query(async ({ ctx, input }) => {
			const sort = input?.sort ?? 'recent'
			const limit = input?.limit ?? DEFAULT_LIST_LIMIT
			const offset = input?.cursor ?? 0
			const userId = ctx.user?.id
			const sortsInSql = sort === 'recent' || sort === 'name'
			const [rows, mineCount] = await Promise.all([
				ctx.db.query.recipes.findMany({
					where: {
						// Never `{ userId: undefined }`: an undefined filter drops the clause and lists private rows.
						...(input?.mine && userId ? { userId } : visibleRecipes(userId)),
						...nameMatchesAllWords(input?.search)
					},
					with: recipeIngredientsWith,
					orderBy: sort === 'name' ? { name: 'asc', id: 'asc' } : { createdAt: 'desc', id: 'desc' },
					// One extra row tells us whether another page exists.
					...(sortsInSql ? { limit: limit + 1, offset } : {})
				}),
				userId ? ctx.db.$count(recipes, eq(recipes.userId, userId)) : 0
			])
			const summaries = rows.map(toRecipeSummary)
			const page = sortsInSql
				? summaries
				: summaries
						.sort((a, b) => b.portionMacros[sort] - a.portionMacros[sort])
						.slice(offset, offset + limit + 1)
			return {
				items: page.slice(0, limit),
				nextCursor: page.length > limit ? offset + limit : null,
				mineCount
			}
		}),

	get: publicProcedure
		.meta({ description: 'Get recipe details with ingredients and macros' })
		.input(z.object({ id: zodTypeID('rcp') }))
		.query(async ({ ctx, input }) => {
			const recipe = await ctx.db.query.recipes.findFirst({
				where: { id: input.id },
				with: recipeIngredientsWithOrdered
			})
			if (!recipe) throw new Error('Recipe not found')
			const isOwner = ctx.user && recipe.userId === ctx.user.id
			if (!(recipe.isPublic || isOwner)) throw new Error('Recipe not found')
			return recipe
		}),

	create: protectedProcedure
		.meta({ description: 'Create a new recipe' })
		.input(insertRecipeSchema)
		.mutation(async ({ ctx, input }) => {
			const now = Date.now()
			const [recipe] = await ctx.db
				.insert(recipes)
				.values({
					userId: ctx.user.id,
					name: input.name,
					instructions: input.instructions,
					sourceUrl: input.sourceUrl ?? null,
					createdAt: now,
					updatedAt: now
				})
				.returning()
			return recipe
		}),

	update: protectedProcedure
		.meta({ description: 'Update recipe name, instructions, portions, discarded fat, or visibility' })
		.input(updateRecipeSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, isPublic, image, ...updates } = input
			await ctx.db
				.update(recipes)
				.set({
					...updates,
					...(isPublic !== undefined && { isPublic }),
					...(image !== undefined && { image }),
					updatedAt: Date.now()
				})
				.where(and(eq(recipes.id, id), eq(recipes.userId, ctx.user.id)))
			return ctx.db.query.recipes.findFirst({
				where: { id },
				with: recipeIngredientsWithOrdered
			})
		}),

	delete: protectedProcedure
		.meta({ description: 'Delete a recipe' })
		.input(z.object({ id: zodTypeID('rcp') }))
		.mutation(async ({ ctx, input }) => {
			const recipe = await ctx.db.query.recipes.findFirst({
				where: { id: input.id, userId: ctx.user.id }
			})
			if (!recipe) throw new TRPCError({ code: 'NOT_FOUND' })

			// Clean up R2 image if it was an upload — only keys this recipe owns
			if (recipe.image?.startsWith(recipe.id)) {
				await ctx.env.IMAGES.delete(`recipes/${recipe.image}`)
			}

			await ctx.db.delete(recipes).where(eq(recipes.id, input.id))
		}),

	addIngredient: protectedProcedure
		.meta({ description: 'Add an ingredient to a recipe by ingredient ID' })
		.input(addIngredientSchema)
		.mutation(async ({ ctx, input }) => {
			await assertRecipeOwnership(ctx.db, input.recipeId, ctx.user.id)
			// Get next sort order
			const existing = await ctx.db
				.select()
				.from(recipeIngredients)
				.where(eq(recipeIngredients.recipeId, input.recipeId))
			const sortOrder = existing.length

			const [newIngredient] = await ctx.db
				.insert(recipeIngredients)
				.values({
					recipeId: input.recipeId,
					ingredientId: input.ingredientId,
					amountGrams: input.amountGrams,
					displayUnit: input.displayUnit ?? null,
					displayAmount: input.displayAmount ?? null,
					preparation: input.preparation ?? null,
					sortOrder
				})
				.returning()

			// Touch recipe updatedAt
			await ctx.db.update(recipes).set({ updatedAt: Date.now() }).where(eq(recipes.id, input.recipeId))

			return ctx.db.query.recipeIngredients.findFirst({
				where: { id: newIngredient.id },
				with: {
					ingredient: { with: { units: true } },
					subrecipe: { with: { recipeIngredients: { with: { ingredient: true } } } }
				}
			})
		}),

	addSubrecipe: protectedProcedure
		.input(
			z.object({
				recipeId: zodTypeID('rcp'),
				subrecipeId: zodTypeID('rcp'),
				portions: z.number().positive().default(1)
			})
		)
		.mutation(async ({ ctx, input }) => {
			await assertRecipeOwnership(ctx.db, input.recipeId, ctx.user.id)
			// Prevent self-reference
			if (input.recipeId === input.subrecipeId) {
				throw new Error('A recipe cannot contain itself as a subrecipe')
			}

			// Cycle detection: walk subrecipeId's own subrecipes recursively
			async function hasCycle(currentId: TypeIDString<'rcp'>, targetId: TypeIDString<'rcp'>): Promise<boolean> {
				const rows = await ctx.db.query.recipeIngredients.findMany({
					where: { recipeId: currentId, subrecipeId: { isNotNull: true } }
				})
				for (const row of rows) {
					if (row.subrecipeId === targetId) return true
					if (row.subrecipeId && (await hasCycle(row.subrecipeId, targetId))) return true
				}
				return false
			}

			if (await hasCycle(input.subrecipeId, input.recipeId)) {
				throw new Error('Adding this subrecipe would create a circular reference')
			}

			// Load subrecipe to compute effective portion size
			const subrecipe = await ctx.db.query.recipes.findFirst({
				where: { id: input.subrecipeId },
				with: { recipeIngredients: { with: { ingredient: true } } }
			})
			if (!subrecipe) throw new Error('Subrecipe not found')

			// Calculate effective portion size
			const rawTotal = subrecipe.recipeIngredients.reduce((sum, ri) => sum + ri.amountGrams, 0)
			const effectiveCookedWeight = subrecipe.cookedWeight ?? rawTotal - (subrecipe.discardedFat ?? 0)
			const effectivePortionSize = subrecipe.portionSize ?? effectiveCookedWeight
			const amountGrams = input.portions * effectivePortionSize

			// Get next sort order
			const existing = await ctx.db
				.select()
				.from(recipeIngredients)
				.where(eq(recipeIngredients.recipeId, input.recipeId))
			const sortOrder = existing.length

			const [newRow] = await ctx.db
				.insert(recipeIngredients)
				.values({
					recipeId: input.recipeId,
					ingredientId: null,
					subrecipeId: input.subrecipeId,
					amountGrams,
					displayUnit: 'portions',
					displayAmount: input.portions,
					sortOrder
				})
				.returning()

			await ctx.db.update(recipes).set({ updatedAt: Date.now() }).where(eq(recipes.id, input.recipeId))

			return ctx.db.query.recipeIngredients.findFirst({
				where: { id: newRow.id },
				with: {
					ingredient: { with: { units: true } },
					subrecipe: { with: { recipeIngredients: { with: { ingredient: true } } } }
				}
			})
		}),

	updateIngredient: protectedProcedure
		.meta({ description: 'Update ingredient amount, unit, or preparation in a recipe' })
		.input(updateIngredientSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...updates } = input
			const ri = await ctx.db.query.recipeIngredients.findFirst({ where: { id } })
			if (!ri) throw new TRPCError({ code: 'NOT_FOUND' })
			await assertRecipeOwnership(ctx.db, ri.recipeId, ctx.user.id)

			await ctx.db.update(recipeIngredients).set(updates).where(eq(recipeIngredients.id, id))

			// Touch parent recipe
			await ctx.db.update(recipes).set({ updatedAt: Date.now() }).where(eq(recipes.id, ri.recipeId))

			return ctx.db.query.recipeIngredients.findFirst({
				where: { id },
				with: {
					ingredient: { with: { units: true } },
					subrecipe: { with: { recipeIngredients: { with: { ingredient: true } } } }
				}
			})
		}),

	removeIngredient: protectedProcedure
		.meta({ description: 'Remove an ingredient from a recipe' })
		.input(z.object({ id: zodTypeID('rci') }))
		.mutation(async ({ ctx, input }) => {
			const ri = await ctx.db.query.recipeIngredients.findFirst({ where: { id: input.id } })
			if (!ri) throw new TRPCError({ code: 'NOT_FOUND' })
			await assertRecipeOwnership(ctx.db, ri.recipeId, ctx.user.id)

			await ctx.db.delete(recipeIngredients).where(eq(recipeIngredients.id, input.id))
			await ctx.db.update(recipes).set({ updatedAt: Date.now() }).where(eq(recipes.id, ri.recipeId))
		})
})
