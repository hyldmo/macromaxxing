import type { Recipe } from '@macromaxxing/db'
import { useRef, useState } from 'react'
import { Button, MarkdownEditor, TRPCError } from '~/components/ui'
import { trpc } from '~/lib/trpc'
import type { CookingSection } from '../utils/sections'
import { GenerateInstructionsButton } from './GenerateInstructionsButton'
import { HighlightedInstructions } from './HighlightedInstructions'

interface RecipeMethodProps {
	recipeId: Recipe['id']
	group: CookingSection
	readOnly: boolean
}

export function RecipeMethod({ recipeId, group, readOnly }: RecipeMethodProps) {
	const [draft, setDraft] = useState<string>()
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
	const utils = trpc.useUtils()
	const options = {
		scope: { id: recipeId },
		onSuccess: () => utils.recipe.get.invalidate({ id: recipeId })
	}
	const update = trpc.recipe.update.useMutation(options)
	const updateSection = trpc.recipe.updateSection.useMutation(options)
	const error = update.error ?? updateSection.error
	const text = draft ?? group.instructions ?? ''

	function save(value: string) {
		clearTimeout(timer.current)
		timer.current = undefined
		setDraft(value)
		const instructions = value.trim() || null
		const onSuccess = () => setDraft(current => (current === value ? undefined : current))
		if (group.id) updateSection.mutate({ id: group.id, instructions }, { onSuccess })
		else update.mutate({ id: recipeId, instructions }, { onSuccess })
	}

	if (readOnly && !text.trim()) return null
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between">
				<h3 className="px-1 font-semibold text-ink-muted text-xs uppercase tracking-wider">Method</h3>
				{!readOnly && (
					<GenerateInstructionsButton
						ingredients={group.ingredients.map(ri => ({
							name: ri.subrecipe?.name ?? ri.ingredient?.name ?? '',
							grams: ri.amountGrams
						}))}
						hasExisting={text.trim().length > 0}
						onGenerated={save}
					/>
				)}
			</div>
			{readOnly ? (
				<HighlightedInstructions markdown={text} ingredients={group.ingredients} />
			) : (
				<MarkdownEditor
					value={text}
					placeholder="Add cooking instructions..."
					onChange={value => {
						setDraft(value)
						clearTimeout(timer.current)
						timer.current = setTimeout(() => save(value), 800)
					}}
					onBlur={() => {
						if (timer.current) save(text)
					}}
				/>
			)}
			{error && (
				<div className="flex items-center gap-2">
					<TRPCError error={error} />
					<Button variant="outline" size="sm" onClick={() => save(text)}>
						Retry
					</Button>
				</div>
			)}
		</div>
	)
}
