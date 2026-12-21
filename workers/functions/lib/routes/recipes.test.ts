import { newId } from '@macromaxxing/db'
import { describe, expect, it, vi } from 'vitest'
import { appRouter } from '../router'

const recipe = (name: string, proteinPer100g: number) => ({
	id: newId('rcp'),
	name,
	image: null,
	isPublic: false,
	userId: 'user_1',
	cookedWeight: null,
	discardedFat: null,
	portionSize: null,
	recipeIngredients: [
		{
			amountGrams: 100,
			subrecipe: null,
			ingredient: { protein: proteinPer100g, carbs: 0, fat: 0, kcal: 0, fiber: 0 }
		}
	]
})

function createCaller(rows: ReturnType<typeof recipe>[]) {
	const db = {
		query: { recipes: { findMany: vi.fn(async () => rows) } },
		$count: vi.fn(async () => rows.length)
	}
	return appRouter.createCaller({ db: db as any, user: { id: 'user_1' } as any, env: {} as any })
}

describe('recipe.list', () => {
	it('ranks a macro sort across every recipe, not just the loaded page', async () => {
		// SQL order (newest first) puts the highest-protein recipe last.
		const caller = createCaller([recipe('Low', 5), recipe('Mid', 20), recipe('High', 40)])

		const first = await caller.recipe.list({ sort: 'protein', limit: 2 })
		expect(first.items.map(r => r.name)).toEqual(['High', 'Mid'])
		expect(first.items[0].portionMacros.protein).toBe(40)
		expect(first.nextCursor).toBe(2)
		expect(first.mineCount).toBe(3)

		const second = await caller.recipe.list({ sort: 'protein', limit: 2, cursor: first.nextCursor })
		expect(second.items.map(r => r.name)).toEqual(['Low'])
		expect(second.nextCursor).toBeNull()
	})
})
