import type { RecipeMacros } from '@macromaxxing/db'
import { useMemo } from 'react'
import type { RouterOutput } from '~/lib/trpc'
import { calculateRecipeMacros } from '../utils/macros'

type Recipe = RouterOutput['recipe']['get']

export function useRecipeCalculations(recipe: Recipe | undefined): RecipeMacros | null {
	return useMemo(() => (recipe ? calculateRecipeMacros(recipe) : null), [recipe])
}
