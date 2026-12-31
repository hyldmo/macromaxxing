import { closestCenter, DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { RecipeSection } from '@macromaxxing/db'
import { type FC, useCallback, useEffect, useState } from 'react'
import { Spinner, TRPCError, type TRPCErrorProps } from '~/components/ui'
import { type RouterOutput, trpc } from '~/lib/trpc'
import { IngredientSearchInput } from './IngredientSearchInput'
import { MacroHeader } from './MacroCell'
import { RecipeIngredientRow } from './RecipeIngredientRow'
import { SubrecipeExpandedRows } from './SubrecipeExpandedRows'

type RecipeIngredient = RouterOutput['recipe']['get']['recipeIngredients'][number]

export interface RecipeIngredientTableProps {
	recipeId: RouterOutput['recipe']['get']['id']
	sectionId?: RecipeSection['id'] | null
	sections?: RecipeSection[]
	recipeIngredients: RecipeIngredient[]
	readOnly?: boolean
}

export const RecipeIngredientTable: FC<RecipeIngredientTableProps> = ({
	recipeId,
	sectionId,
	sections,
	recipeIngredients,
	readOnly
}) => {
	const [pendingIngredients, setPendingIngredients] = useState<string[]>([])
	const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
	const [sortError, setSortError] = useState<TRPCErrorProps['error']>(null)
	const utils = trpc.useUtils()
	const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }))

	const updateMutation = trpc.recipe.updateIngredient.useMutation({ onError: setSortError })

	async function handleDragEnd(event: DragEndEvent) {
		const { active, over } = event
		if (readOnly || !over || active.id === over.id) return

		const oldIndex = recipeIngredients.findIndex(ri => ri.id === active.id)
		const newIndex = recipeIngredients.findIndex(ri => ri.id === over.id)
		if (oldIndex === -1 || newIndex === -1) return

		// Other sections can occupy slots between these rows in the recipe.
		const reordered = arrayMove(recipeIngredients, oldIndex, newIndex)
		const replacements = new Map<RecipeIngredient['id'], RecipeIngredient>()
		const min = Math.min(oldIndex, newIndex)
		const max = Math.max(oldIndex, newIndex)
		for (let i = min; i <= max; i++) {
			const slot = recipeIngredients[i]
			replacements.set(slot.id, { ...reordered[i], sortOrder: slot.sortOrder })
		}

		setSortError(null)
		utils.recipe.get.setData({ id: recipeId }, prev => {
			if (!prev) return prev
			return { ...prev, recipeIngredients: prev.recipeIngredients.map(ri => replacements.get(ri.id) ?? ri) }
		})
		await Promise.allSettled(
			Array.from(replacements.values(), ({ id, sortOrder }) => updateMutation.mutateAsync({ id, sortOrder }))
		)
		await utils.recipe.get.invalidate({ id: recipeId })
	}

	const addPending = useCallback((name: string) => {
		setPendingIngredients(prev => [...prev, name])
	}, [])

	const removePending = useCallback((name: string) => {
		setPendingIngredients(prev => prev.filter(n => n.toLowerCase() !== name.toLowerCase()))
	}, [])

	function toggleExpand(id: string) {
		setExpandedIds(prev => {
			const next = new Set(prev)
			if (next.has(id)) next.delete(id)
			else next.add(id)
			return next
		})
	}

	// Auto-clear pending ingredients when they appear in real data
	useEffect(() => {
		if (pendingIngredients.length === 0) return
		const currentNames = new Set(
			recipeIngredients.filter(ri => ri.ingredient != null).map(ri => ri.ingredient!.name.toLowerCase())
		)
		setPendingIngredients(prev => prev.filter(name => !currentNames.has(name.toLowerCase())))
	}, [recipeIngredients, pendingIngredients.length])

	return (
		<div className="space-y-2">
			{!readOnly && (
				<IngredientSearchInput
					recipeId={recipeId}
					sectionId={sectionId}
					onAddPending={addPending}
					onRemovePending={removePending}
				/>
			)}
			{sortError && <TRPCError error={sortError} />}
			<div className="overflow-x-auto rounded-md border border-edge">
				<DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
					<SortableContext items={recipeIngredients.map(ri => ri.id)} strategy={verticalListSortingStrategy}>
						<table className="w-full text-sm max-sm:block max-sm:[&_tbody]:block">
							<thead className="max-sm:sr-only">
								<tr className="border-edge border-b bg-surface-2/50">
									<th className="px-2 py-1.5 text-left font-medium text-ink-muted text-xs">Item</th>
									<th className="px-2 py-1.5 text-left font-medium text-ink-muted text-xs">Amount</th>
									<MacroHeader macro="protein" label="Prot" />
									<MacroHeader macro="carbs" label="Carbs" />
									<MacroHeader macro="fat" label="Fat" />
									<MacroHeader macro="fiber" label="Fiber" className="hidden 2xl:table-cell" />
									<MacroHeader macro="kcal" label="Kcal" />
									{!readOnly && <th className="w-8" />}
								</tr>
							</thead>
							{recipeIngredients.map(ri => {
								const isExpanded = expandedIds.has(ri.id)
								return (
									<RecipeIngredientRow
										key={ri.id}
										ri={ri}
										recipeId={recipeId}
										sections={sections}
										readOnly={readOnly}
										expanded={isExpanded}
										onToggleExpand={() => toggleExpand(ri.id)}
									/>
								)
							})}
							{recipeIngredients.map(ri => {
								if (!(ri.subrecipe && expandedIds.has(ri.id))) return null
								const rawTotal = ri.subrecipe.recipeIngredients.reduce(
									(sum, sri) => sum + sri.amountGrams,
									0
								)
								const effectiveWeight = ri.subrecipe.cookedWeight ?? rawTotal
								const scaleFactor = effectiveWeight > 0 ? ri.amountGrams / effectiveWeight : 0
								return (
									<SubrecipeExpandedRows
										key={`expanded-${ri.id}`}
										subrecipeIngredients={ri.subrecipe.recipeIngredients}
										scaleFactor={scaleFactor}
										readOnly={readOnly}
									/>
								)
							})}
							{pendingIngredients.length > 0 && (
								<tbody>
									{pendingIngredients.map(name => (
										<tr
											key={`pending-${name}`}
											className="border-edge/50 border-b max-sm:[&>td:not(:first-child)]:hidden"
										>
											<td className="px-2 py-1.5">
												<div className="flex items-center gap-2">
													<Spinner className="size-3" />
													<span className="text-ink-muted text-sm">{name}</span>
												</div>
											</td>
											<td className="px-2 py-1.5 text-right font-mono text-ink-faint text-sm">
												&mdash;
											</td>
											<td className="px-2 py-1.5 text-right font-mono text-ink-faint text-sm">
												&mdash;
											</td>
											<td className="px-2 py-1.5 text-right font-mono text-ink-faint text-sm">
												&mdash;
											</td>
											<td className="px-2 py-1.5 text-right font-mono text-ink-faint text-sm">
												&mdash;
											</td>
											<td className="hidden px-2 py-1.5 text-right font-mono text-ink-faint text-sm 2xl:table-cell">
												&mdash;
											</td>
											<td className="px-2 py-1.5 text-right font-mono text-ink-faint text-sm">
												&mdash;
											</td>
											{!readOnly && <td className="w-8" />}
										</tr>
									))}
								</tbody>
							)}
							{recipeIngredients.length === 0 && pendingIngredients.length === 0 && (
								<tbody>
									<tr>
										<td
											colSpan={readOnly ? 6 : 7}
											className="px-2 py-8 text-center text-ink-faint text-sm"
										>
											{readOnly
												? sections?.length
													? 'No ingredients in this section.'
													: 'No ingredients in this recipe.'
												: 'No ingredients yet. Search above to add some.'}
										</td>
										{/* Fiber column, only present at 2xl — see RecipeIngredientRow */}
										<td className="hidden 2xl:table-cell" />
									</tr>
								</tbody>
							)}
						</table>
					</SortableContext>
				</DndContext>
			</div>
		</div>
	)
}
