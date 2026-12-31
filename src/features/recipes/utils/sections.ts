import type { RecipeSection } from '@macromaxxing/db'
import type { RouterOutput } from '~/lib/trpc'

type Recipe = RouterOutput['recipe']['get']

export interface CookingSection {
	id: RecipeSection['id'] | null
	name: string
	ingredients: Recipe['recipeIngredients']
	instructions: string | null
}

/** Keep the original recipe method and any unassigned ingredients together after the named sections. */
export function cookingSections(recipe: Recipe): CookingSection[] {
	const { sections = [], recipeIngredients, instructions } = recipe
	if (!sections.length) return [{ id: null, name: '', ingredients: recipeIngredients, instructions }]

	const bySection = Map.groupBy(recipeIngredients, row => row.sectionId)
	const groups: CookingSection[] = sections.map(({ id, name, instructions }) => ({
		id,
		name,
		instructions,
		ingredients: bySection.get(id) ?? []
	}))
	const remaining = bySection.get(null) ?? []
	if (remaining.length || instructions?.trim()) {
		groups.push({ id: null, name: 'Rest of recipe', ingredients: remaining, instructions })
	}
	return groups
}
