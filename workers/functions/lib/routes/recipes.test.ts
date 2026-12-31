import { readdirSync, readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { calculateRecipeMacros, newId, relations, users } from '@macromaxxing/db'
import { drizzle, type PreparedQuery } from 'drizzle-orm/better-sqlite3'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { appRouter } from '../router'

const recipe = (name: string, proteinPer100g: number) => ({
	id: newId('rcp'),
	name,
	image: null,
	isPublic: false,
	userId: 'user_1',
	prepMinutes: null,
	cookMinutes: null,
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

async function sectionFixture() {
	const db = drizzle(':memory:', { relations })
	onTestFinished(() => db.$client.close())
	const migrations = new URL('../../../../packages/db/drizzle/', import.meta.url)
	for (const file of readdirSync(migrations).sort()) {
		if (file.endsWith('.sql')) db.$client.exec(readFileSync(new URL(file, migrations), 'utf8'))
	}
	// Run D1 batches as one SQLite transaction.
	Object.assign(db, {
		batch: (queries: { prepare: () => PreparedQuery }[]) =>
			db.transaction(() => queries.map(query => query.prepare().execute().sync()))
	})
	function caller(id: string) {
		const user = { id, email: `${id}@example.com` }
		db.insert(users)
			.values({ ...user, createdAt: Date.now() })
			.run()
		return appRouter.createCaller({ db: db as any, user, env: {} as any })
	}
	const owner = caller('owner')
	const { id: ingredientId } = await owner.ingredient.create({
		name: 'Rice',
		kcal: 360,
		carbs: 80,
		protein: 7,
		fat: 1,
		fiber: 1
	})
	const { id: recipeId } = await owner.recipe.create({ name: 'Rice bowl', instructions: 'Rinse.\n\nSimmer.' })
	return { owner: owner.recipe, other: caller('other').recipe, recipeId, ingredientId }
}

it('saves, lists and clears whole minutes for prep and cooking independently', async () => {
	const { owner, recipeId } = await sectionFixture()
	const unset = { prepMinutes: null, cookMinutes: null }
	expect(await owner.get({ id: recipeId })).toMatchObject(unset)

	const times = { prepMinutes: 0, cookMinutes: 20 }
	const created = await owner.create({ name: 'Stock', ...times })
	expect(created).toMatchObject(times)
	const { id } = created
	expect((await owner.list({ search: 'Stock' })).items).toMatchObject([{ id, ...times }])
	expect(await owner.search({ search: 'Stock' })).toMatchObject([{ id, ...times }])

	expect(await owner.update({ id, cookMinutes: null })).toMatchObject({ prepMinutes: 0, cookMinutes: null })
	await owner.update({ id, prepMinutes: null, cookMinutes: 0 })
	expect(await owner.get({ id })).toMatchObject({ prepMinutes: null, cookMinutes: 0 })

	const invalid = { code: 'BAD_REQUEST' }
	await expect(owner.create({ name: 'Soup', prepMinutes: -1 })).rejects.toMatchObject(invalid)
	await expect(owner.update({ id, cookMinutes: 1.5 })).rejects.toMatchObject(invalid)
})

describe('recipe sections', () => {
	it('moves all unassigned rows and preserves both methods and whole-recipe macros when removing a section', async () => {
		const { owner, recipeId, ingredientId } = await sectionFixture()
		const { id: subrecipeId } = await owner.create({ name: 'Stock' })
		await owner.addIngredient({ recipeId: subrecipeId, ingredientId, amountGrams: 10 })
		const sauce = await owner.addSection({ recipeId, name: 'Sauce' })
		await owner.addIngredient({ recipeId, sectionId: sauce.id, ingredientId, amountGrams: 20 })
		await owner.addIngredient({ recipeId, ingredientId, amountGrams: 100 })
		const stock = await owner.addSubrecipe({ recipeId, subrecipeId, sectionId: sauce.id })
		expect(stock?.sectionId).toBe(sauce.id)
		await owner.updateIngredient({ id: stock!.id, sectionId: null })
		const before = await owner.get({ id: recipeId })
		const rice = await owner.addSection({
			recipeId,
			name: 'Rice',
			instructions: 'Fluff.',
			includeUnsectioned: true
		})
		expect(rice.instructions).toBe('Rinse.\n\nSimmer.\n\nFluff.')
		const grouped = await owner.get({ id: recipeId })
		expect(grouped.instructions).toBeNull()
		expect(grouped.sections).toEqual([sauce, rice])
		expect(grouped.recipeIngredients.map(row => row.sectionId)).toEqual([sauce.id, rice.id, rice.id])
		expect(calculateRecipeMacros(grouped)).toEqual(calculateRecipeMacros(before))

		await owner.updateSection({ id: sauce.id, name: 'Dressing', sortOrder: rice.sortOrder })
		const updated = await owner.update({ id: recipeId, instructions: 'Serve.' })
		expect(updated.sections.map(section => section.name)).toEqual(['Rice', 'Dressing'])
		await owner.removeSection({ id: rice.id })
		const after = await owner.get({ id: recipeId })
		expect(after.instructions).toBe('Serve.\n\nRinse.\n\nSimmer.\n\nFluff.')
		expect(after.recipeIngredients).toEqual(before.recipeIngredients)
		expect(after.sections.map(section => section.name)).toEqual(['Dressing'])
	})

	it('restricts edits to the owner and rejects assignments across recipes', async () => {
		const { owner, other, recipeId, ingredientId } = await sectionFixture()
		const { id } = await owner.addSection({ recipeId, name: 'Rice' })
		const hidden = { code: 'NOT_FOUND' }
		await expect(other.update({ id: recipeId, name: 'Changed' })).rejects.toMatchObject(hidden)
		const own = await other.create({ name: 'Other' })
		await expect(other.addSubrecipe({ recipeId: own.id, subrecipeId: recipeId })).rejects.toMatchObject(hidden)

		await owner.update({ id: recipeId, isPublic: true })
		expect((await other.get({ id: recipeId })).sections).toMatchObject([{ id, name: 'Rice' }])
		await expect(other.addSection({ recipeId, name: 'Other' })).rejects.toMatchObject(hidden)
		await expect(other.updateSection({ id, name: 'Other' })).rejects.toMatchObject(hidden)
		await expect(other.removeSection({ id })).rejects.toMatchObject(hidden)

		const second = await owner.create({ name: 'Second' })
		const input = { recipeId: second.id, ingredientId, amountGrams: 10 }
		const row = await owner.addIngredient(input)
		await expect(owner.addIngredient({ ...input, sectionId: id })).rejects.toMatchObject(hidden)
		await expect(owner.updateIngredient({ id: row!.id, sectionId: id })).rejects.toMatchObject(hidden)
		await expect(
			owner.addSubrecipe({ recipeId: second.id, sectionId: id, subrecipeId: recipeId })
		).rejects.toMatchObject(hidden)
	})
})
