import type { Recipe } from '@macromaxxing/db'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Button, Spinner, TRPCError } from '~/components/ui'
import { BatchMultiplierPills } from '~/features/recipes/components/BatchMultiplierPills'
import { CookIngredientList } from '~/features/recipes/components/CookIngredientList'
import { CookInstructionSteps } from '~/features/recipes/components/CookInstructionSteps'
import { CookPortionSummary } from '~/features/recipes/components/CookPortionSummary'
import { RecipeTimes } from '~/features/recipes/components/RecipeTimes'
import { useRecipeCalculations } from '~/features/recipes/hooks/useRecipeCalculations'
import { cookingSections } from '~/features/recipes/utils/sections'
import { getImageAttribution, getImageUrl, isExternalImage, prefetchRoute, useDocumentTitle } from '~/lib'
import { trpc } from '~/lib/trpc'
import type { Route } from './+types/recipes.$id_.cook'

export const clientLoader = ({ params }: Route.ClientLoaderArgs) =>
	prefetchRoute(utils => [utils.recipe.get.ensureData({ id: params.id as Recipe['id'] })])

export default function CookModePage() {
	const { id } = useParams<{ id: Recipe['id'] }>()
	const recipeQuery = trpc.recipe.get.useQuery({ id: id! }, { enabled: !!id })
	const [batchSize, setBatchSize] = useState(1)
	const [targetPortions, setTargetPortions] = useState<number | null>(null)

	const recipe = recipeQuery.data
	const calculations = useRecipeCalculations(recipe)

	useDocumentTitle(recipe ? `Cook: ${recipe.name}` : 'Cook Mode')

	if (recipeQuery.isLoading) {
		return (
			<div className="flex justify-center py-12">
				<Spinner />
			</div>
		)
	}

	if (!(recipe && calculations)) {
		if (recipeQuery.error) return <TRPCError error={recipeQuery.error} />
		return null
	}

	const { cookedWeight, portionSize } = calculations
	const hasPortions = recipe.portionSize != null
	// Whole portions, so the recipe's own count shows the amounts as written: a yield of 4.99 is 5, not a rescale
	const basePortions = Math.max(1, Math.round(cookedWeight / portionSize))
	const activePortions = targetPortions ?? basePortions
	const effectiveBatchSize = hasPortions ? activePortions / basePortions : batchSize
	const totalPortions = Math.round(basePortions * effectiveBatchSize * 10) / 10
	// Scaled amounts from 10 up read as whole numbers (343 ml, not 342.9). Unscaled ones stay as typed.
	const scaleAmount = (amount: number) => {
		const scaled = amount * effectiveBatchSize
		return effectiveBatchSize !== 1 && scaled >= 10 ? Math.round(scaled) : scaled
	}

	return (
		<div className="mx-auto max-w-2xl space-y-6">
			{recipeQuery.error && <TRPCError error={recipeQuery.error} />}
			{/* Header */}
			<div className="space-y-1">
				<div className="flex items-center gap-3">
					<Link to={`/recipes/${id}`}>
						<Button variant="ghost" size="icon">
							<ArrowLeft className="size-4" />
						</Button>
					</Link>
					<h1 className="font-semibold text-ink text-lg">{recipe.name}</h1>
				</div>
				<RecipeTimes recipe={recipe} />
			</div>

			{/* Recipe image */}
			{recipe.image && (
				<div className="relative">
					<img
						src={getImageUrl(recipe.image)}
						alt={recipe.name}
						className="h-48 w-full border border-edge bg-surface-0 object-cover"
					/>
					{isExternalImage(recipe.image) && (
						<span className="absolute right-2 bottom-2 bg-surface-0/80 px-2 py-0.5 text-ink-faint text-xs">
							from {getImageAttribution(recipe.image)}
						</span>
					)}
				</div>
			)}

			{/* Batch multiplier + portion count */}
			<div className="space-y-2">
				{hasPortions ? (
					<BatchMultiplierPills
						value={activePortions}
						base={basePortions}
						onChange={setTargetPortions}
						portionMode
					/>
				) : (
					<BatchMultiplierPills value={batchSize} onChange={setBatchSize} />
				)}
				<p className="text-ink-muted text-sm">
					Makes{' '}
					<span className="font-mono font-semibold text-ink tabular-nums">
						{totalPortions % 1 === 0 ? totalPortions : totalPortions.toFixed(1)}
					</span>{' '}
					{totalPortions === 1 ? 'portion' : 'portions'}
				</p>
			</div>

			{cookingSections(recipe).map(({ id, name, ingredients: rows, instructions }) => {
				if (!(rows.length || instructions?.trim())) return null
				const ingredients = rows.map(row => ({
					...row,
					amountGrams: row.amountGrams * effectiveBatchSize,
					displayAmount: row.displayAmount || row.subrecipeId ? scaleAmount(row.displayAmount ?? 1) : null
				}))
				return (
					<section key={id ?? recipe.id} className="space-y-4">
						{name && (
							<h2 className="border-edge border-t pt-4 font-semibold text-ink text-lg [overflow-wrap:anywhere]">
								{name}
							</h2>
						)}
						{ingredients.length > 0 && <CookIngredientList ingredients={ingredients} />}
						{instructions?.trim() && (
							<CookInstructionSteps markdown={instructions} ingredients={ingredients} />
						)}
					</section>
				)
			})}

			{/* Per-portion macro summary */}
			<CookPortionSummary portion={calculations.portion} />
		</div>
	)
}
