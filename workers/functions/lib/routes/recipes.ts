import {
	calculateRecipeMacros,
	newId,
	type Recipe,
	type RecipeMacroSource,
	recipeIngredients,
	recipeSections,
	recipes,
	type TypeIDString,
	zImageSource,
	zodTypeID
} from '@macromaxxing/db'
import { TRPCError } from '@trpc/server'
import { and, eq, isNull, ne, type SQLWrapper, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../db'
import { escapeLikePattern, paginationFields, searchField } from '../list-inputs'
import { protectedProcedure, publicProcedure, router } from '../trpc'

async function assertRecipeOwnership(
	db: Database,
	recipeId: TypeIDString<'rcp'>,
	userId: string,
	sectionId?: TypeIDString<'rcs'> | null
) {
	const recipe = await db.query.recipes.findFirst({
		where: { id: recipeId, userId, ...(sectionId && { sections: { id: sectionId } }) },
		columns: { id: true }
	})
	if (!recipe) throw new TRPCError({ code: 'NOT_FOUND' })
}

async function getOwnedSection(db: Database, id: TypeIDString<'rcs'>, userId: string) {
	const section = await db.query.recipeSections.findFirst({ where: { id, recipe: { userId } } })
	if (!section) throw new TRPCError({ code: 'NOT_FOUND' })
	return section
}

// Read both methods inside the batch so a concurrent edit cannot be lost between the read and the move.
function mergeInstructions(first: SQLWrapper, second: SQLWrapper | string | null) {
	return sql`nullif(concat_ws(${'\n\n'}, nullif(${first}, ''), nullif(${second}, '')), '')`
}

function nextSortOrder(table: typeof recipeIngredients | typeof recipeSections, recipeId: Recipe['id']) {
	return sql`(select coalesce(max(${table.sortOrder}), -1) + 1 from ${table} where ${table.recipeId} = ${recipeId})`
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
	sections: { orderBy: { sortOrder: 'asc', id: 'asc' } },
	recipeIngredients: {
		...recipeIngredientsWith.recipeIngredients,
		orderBy: { sortOrder: 'asc' }
	}
} as const

const minutes = z.number().int().nonnegative().nullish()

// TODO: Replace with drizzle-zod once Buffer type detection is fixed for Cloudflare Workers
// See: https://github.com/drizzle-team/drizzle-orm/pull/5192
const insertRecipeSchema = z.object({
	name: z.string().min(1),
	instructions: z.string().optional(),
	prepMinutes: minutes,
	cookMinutes: minutes,
	sourceUrl: z.string().url().nullable().optional()
})

const updateRecipeSchema = z.object({
	id: zodTypeID('rcp'),
	name: z.string().min(1).optional(),
	instructions: z.string().nullable().optional(),
	prepMinutes: minutes,
	cookMinutes: minutes,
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
	sectionId: zodTypeID('rcs').nullish(),
	ingredientId: zodTypeID('ing'),
	amountGrams: z.number().positive(),
	displayUnit: z.string().nullable().optional(),
	displayAmount: z.number().positive().nullable().optional(),
	preparation: z.string().nullable().optional()
})

const updateIngredientSchema = z.object({
	id: zodTypeID('rci'),
	sectionId: zodTypeID('rcs').nullish(),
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

type RecipeWithIngredients = RecipeMacroSource &
	Pick<Recipe, 'id' | 'name' | 'image' | 'isPublic' | 'userId' | 'prepMinutes' | 'cookMinutes'>

/** Lean row for `list` and `search`: the portion is priced here, so no ingredient tree ships. */
function toRecipeSummary(recipe: RecipeWithIngredients) {
	const { cookedWeight, portion } = calculateRecipeMacros(recipe)
	return {
		id: recipe.id,
		name: recipe.name,
		image: recipe.image,
		isPublic: recipe.isPublic,
		userId: recipe.userId,
		prepMinutes: recipe.prepMinutes,
		cookMinutes: recipe.cookMinutes,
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
				'Search recipes by name to find a recipe to log or plan. Results include prep and cook times in minutes and per-portion macros. Each word in search must appear in the name, in any order. Set limit and offset to page through results. Use recipe.get for ingredients.'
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
				'List your recipes and public recipes with prep and cook times in minutes and per-portion macros. Each word in search must appear in the name. Set mine to show only your recipes. The sort options are recent (newest first), name (A-Z), or a per-portion macro (highest first). Set limit for page size. Pass nextCursor as cursor for the next page. A null nextCursor marks the last page. mineCount is how many recipes you own. Use recipe.get for ingredients.'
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
		.meta({
			description: 'Get a recipe with ordered cooking sections and a flat ingredient list keyed by sectionId'
		})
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
					prepMinutes: input.prepMinutes,
					cookMinutes: input.cookMinutes,
					sourceUrl: input.sourceUrl ?? null,
					createdAt: now,
					updatedAt: now
				})
				.returning()
			return recipe
		}),

	update: protectedProcedure
		.meta({
			description:
				'Update recipe name, instructions, prep and cook times, portions, discarded fat, or visibility. Set prepMinutes or cookMinutes to null to clear that time.'
		})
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
			const recipe = await ctx.db.query.recipes.findFirst({
				where: { id, userId: ctx.user.id },
				with: recipeIngredientsWithOrdered
			})
			if (!recipe) throw new TRPCError({ code: 'NOT_FOUND' })
			return recipe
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

	addSection: protectedProcedure
		.meta({
			description:
				'Append a cooking section. Set includeUnsectioned to move all unassigned ingredients and the recipe instructions into it. Any new instructions follow the existing ones.'
		})
		.input(
			z.object({
				recipeId: zodTypeID('rcp'),
				name: z.string().trim().min(1),
				instructions: z.string().optional(),
				includeUnsectioned: z.boolean().optional()
			})
		)
		.mutation(async ({ ctx, input }) => {
			const { recipeId, name, instructions, includeUnsectioned } = input
			await assertRecipeOwnership(ctx.db, recipeId, ctx.user.id)
			const id = newId('rcs')
			const method = sql`(select ${recipes.instructions} from ${recipes} where ${recipes.id} = ${recipeId})`
			const moveIngredients = ctx.db
				.update(recipeIngredients)
				.set({ sectionId: id })
				.where(and(eq(recipeIngredients.recipeId, recipeId), isNull(recipeIngredients.sectionId)))
			const [[section]] = await ctx.db.batch([
				ctx.db
					.insert(recipeSections)
					.values({
						id,
						recipeId,
						name,
						instructions: includeUnsectioned
							? mergeInstructions(method, instructions ?? null)
							: instructions,
						sortOrder: nextSortOrder(recipeSections, recipeId)
					})
					.returning(),
				ctx.db
					.update(recipes)
					.set({ updatedAt: Date.now(), instructions: includeUnsectioned ? null : undefined })
					.where(eq(recipes.id, recipeId)),
				...(includeUnsectioned ? [moveIngredients] : [])
			])
			return section
		}),

	updateSection: protectedProcedure
		.meta({
			description: 'Rename a section, edit its instructions or swap positions with the section at sortOrder'
		})
		.input(
			z.object({
				id: zodTypeID('rcs'),
				name: z.string().trim().min(1).optional(),
				instructions: z.string().nullish(),
				sortOrder: z.number().int().optional()
			})
		)
		.mutation(async ({ ctx, input }) => {
			const { id, ...updates } = input
			const section = await getOwnedSection(ctx.db, id, ctx.user.id)
			if (Object.values(updates).every(value => value === undefined)) return section
			const swap =
				updates.sortOrder !== undefined && updates.sortOrder !== section.sortOrder
					? ctx.db
							.update(recipeSections)
							.set({ sortOrder: section.sortOrder })
							.where(
								and(
									eq(recipeSections.recipeId, section.recipeId),
									eq(recipeSections.sortOrder, updates.sortOrder),
									ne(recipeSections.id, id)
								)
							)
					: null
			const [[updated]] = await ctx.db.batch([
				ctx.db.update(recipeSections).set(updates).where(eq(recipeSections.id, id)).returning(),
				...(swap ? [swap] : []),
				ctx.db.update(recipes).set({ updatedAt: Date.now() }).where(eq(recipes.id, section.recipeId))
			])
			return updated
		}),

	removeSection: protectedProcedure
		.meta({
			description:
				'Remove a cooking section. Its ingredients become unassigned and its instructions return to the recipe.'
		})
		.input(z.object({ id: zodTypeID('rcs') }))
		.mutation(async ({ ctx, input }) => {
			const { id, recipeId } = await getOwnedSection(ctx.db, input.id, ctx.user.id)
			const method = sql`(select ${recipeSections.instructions} from ${recipeSections} where ${recipeSections.id} = ${id})`
			await ctx.db.batch([
				ctx.db
					.update(recipes)
					.set({ updatedAt: Date.now(), instructions: mergeInstructions(recipes.instructions, method) })
					.where(eq(recipes.id, recipeId)),
				ctx.db.delete(recipeSections).where(eq(recipeSections.id, id))
			])
		}),

	addIngredient: protectedProcedure
		.meta({ description: 'Add an ingredient to a recipe by ingredient ID, optionally in a cooking section' })
		.input(addIngredientSchema)
		.mutation(async ({ ctx, input }) => {
			await assertRecipeOwnership(ctx.db, input.recipeId, ctx.user.id, input.sectionId)
			const [newIngredient] = await ctx.db
				.insert(recipeIngredients)
				.values({
					recipeId: input.recipeId,
					sectionId: input.sectionId,
					ingredientId: input.ingredientId,
					amountGrams: input.amountGrams,
					displayUnit: input.displayUnit ?? null,
					displayAmount: input.displayAmount ?? null,
					preparation: input.preparation ?? null,
					sortOrder: nextSortOrder(recipeIngredients, input.recipeId)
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
		.meta({ description: 'Add portions of a recipe as an ingredient, optionally in a cooking section' })
		.input(
			z.object({
				recipeId: zodTypeID('rcp'),
				sectionId: zodTypeID('rcs').nullish(),
				subrecipeId: zodTypeID('rcp'),
				portions: z.number().positive().default(1)
			})
		)
		.mutation(async ({ ctx, input }) => {
			await assertRecipeOwnership(ctx.db, input.recipeId, ctx.user.id, input.sectionId)
			// Prevent self-reference
			if (input.recipeId === input.subrecipeId) {
				throw new Error('A recipe cannot contain itself as a subrecipe')
			}

			const subrecipe = await ctx.db.query.recipes.findFirst({
				where: { id: input.subrecipeId, ...visibleRecipes(ctx.user.id) },
				with: { recipeIngredients: { with: { ingredient: true } } }
			})
			if (!subrecipe) throw new TRPCError({ code: 'NOT_FOUND' })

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

			// Calculate effective portion size
			const rawTotal = subrecipe.recipeIngredients.reduce((sum, ri) => sum + ri.amountGrams, 0)
			const effectiveCookedWeight = subrecipe.cookedWeight ?? rawTotal - (subrecipe.discardedFat ?? 0)
			const effectivePortionSize = subrecipe.portionSize ?? effectiveCookedWeight
			const amountGrams = input.portions * effectivePortionSize

			const [newRow] = await ctx.db
				.insert(recipeIngredients)
				.values({
					recipeId: input.recipeId,
					sectionId: input.sectionId,
					ingredientId: null,
					subrecipeId: input.subrecipeId,
					amountGrams,
					displayUnit: 'portions',
					displayAmount: input.portions,
					sortOrder: nextSortOrder(recipeIngredients, input.recipeId)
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
		.meta({
			description: 'Edit an ingredient or move it to a cooking section. Set sectionId to null to unassign it.'
		})
		.input(updateIngredientSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...updates } = input
			const ri = await ctx.db.query.recipeIngredients.findFirst({ where: { id } })
			if (!ri) throw new TRPCError({ code: 'NOT_FOUND' })
			await assertRecipeOwnership(ctx.db, ri.recipeId, ctx.user.id, input.sectionId)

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
