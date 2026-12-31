import type { RecipeSection } from '@macromaxxing/db'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button, Input, Modal, SaveButton, TRPCError } from '~/components/ui'
import { type RouterOutput, trpc } from '~/lib/trpc'
import { cookingSections } from '../utils/sections'
import { RecipeIngredientTable } from './RecipeIngredientTable'
import { RecipeMethod } from './RecipeMethod'

interface RecipeSectionsProps {
	recipe: RouterOutput['recipe']['get']
	readOnly: boolean
	children: ReactNode
}

export function RecipeSections({ recipe, readOnly, children }: RecipeSectionsProps) {
	const { sections = [] } = recipe
	const groups = cookingSections(recipe)
	const [newName, setNewName] = useState<string | null>(null)
	const [removing, setRemoving] = useState<RecipeSection | null>(null)
	const utils = trpc.useUtils()
	const refresh = () => utils.recipe.get.invalidate({ id: recipe.id })
	const scope = { id: recipe.id }
	const add = trpc.recipe.addSection.useMutation({
		scope,
		onSuccess: async () => {
			await refresh()
			setNewName(null)
		}
	})
	const update = trpc.recipe.updateSection.useMutation({ scope, onSuccess: refresh })
	const remove = trpc.recipe.removeSection.useMutation({
		scope,
		onSuccess: async () => {
			await refresh()
			setRemoving(null)
		}
	})
	const canMove = groups.some(group => !group.id && (group.ingredients.length || group.instructions?.trim()))

	return (
		<>
			{!readOnly && (
				<div className="flex items-center justify-between">
					<h2 className="px-1 font-semibold text-ink-muted text-xs uppercase tracking-wider">
						{sections.length ? 'Sections' : 'Ingredients'}
					</h2>
					<Button
						variant="outline"
						size="sm"
						disabled={add.isPending}
						onClick={() => {
							add.reset()
							setNewName('')
						}}
					>
						<Plus className="size-3.5" />
						Add section
					</Button>
				</div>
			)}
			{update.error && <TRPCError error={update.error} />}
			{groups.map((group, index) => {
				const section = sections[index]
				if (readOnly && !group.ingredients.length && !group.instructions?.trim() && group.id) return null
				return (
					<section
						key={group.id ?? recipe.id}
						className="space-y-3 border-edge [&+section]:border-t [&+section]:pt-4"
					>
						{section && !readOnly ? (
							<div className="flex items-center gap-1">
								<Input
									key={section.name}
									aria-label="Section name"
									defaultValue={section.name}
									className="min-w-0 flex-1 border-transparent bg-transparent px-1 font-semibold text-base hover:border-edge"
									onKeyDown={event => {
										if (event.key === 'Enter') event.currentTarget.blur()
									}}
									onBlur={event => {
										const input = event.currentTarget
										input.value = input.value.trim() || section.name
										if (input.value !== section.name)
											update.mutate({ id: section.id, name: input.value })
									}}
								/>
								{sections.length > 1 && (
									<>
										<Button
											variant="ghost"
											size="icon"
											aria-label={`Move ${section.name} up`}
											disabled={index === 0 || update.isPending}
											onClick={() =>
												update.mutate({
													id: section.id,
													sortOrder: sections[index - 1].sortOrder
												})
											}
										>
											<ArrowUp className="size-4" />
										</Button>
										<Button
											variant="ghost"
											size="icon"
											aria-label={`Move ${section.name} down`}
											disabled={index === sections.length - 1 || update.isPending}
											onClick={() =>
												update.mutate({
													id: section.id,
													sortOrder: sections[index + 1].sortOrder
												})
											}
										>
											<ArrowDown className="size-4" />
										</Button>
									</>
								)}
								<Button
									variant="ghost"
									size="icon"
									aria-label={`Remove ${section.name}`}
									disabled={remove.isPending}
									onClick={() => {
										remove.reset()
										setRemoving(section)
									}}
								>
									<Trash2 className="size-4" />
								</Button>
							</div>
						) : group.name ? (
							<h2 className="px-1 font-semibold text-base text-ink [overflow-wrap:anywhere]">
								{group.name}
							</h2>
						) : null}
						{(!readOnly || group.ingredients.length > 0) && (
							<RecipeIngredientTable
								recipeId={recipe.id}
								sectionId={group.id}
								sections={sections}
								recipeIngredients={group.ingredients}
								readOnly={readOnly}
							/>
						)}
						{!sections.length && children}
						<RecipeMethod recipeId={recipe.id} group={group} readOnly={readOnly} />
					</section>
				)
			})}
			{sections.length > 0 && children}

			{newName !== null && (
				<Modal className="w-full max-w-sm p-4" onClose={() => setNewName(null)}>
					<form
						className="space-y-4"
						onSubmit={event => {
							event.preventDefault()
							add.mutate({
								recipeId: recipe.id,
								name: newName.trim(),
								includeUnsectioned: new FormData(event.currentTarget).has('includeUnsectioned')
							})
						}}
						onKeyDown={event => {
							if (event.key === 'Escape') setNewName(null)
						}}
					>
						<h3 className="font-semibold text-ink">Add section</h3>
						<label className="block space-y-1.5 text-ink-muted text-sm">
							Section name
							<Input
								autoFocus
								placeholder="Infusion"
								value={newName}
								onChange={event => setNewName(event.target.value)}
							/>
						</label>
						{canMove && (
							<label className="flex items-start gap-2 text-ink-muted text-sm">
								<input type="checkbox" name="includeUnsectioned" className="mt-1 accent-accent" />
								{sections.length
									? 'Move the remaining ingredients and method here'
									: 'Move the current ingredients and method here'}
							</label>
						)}
						<div className="flex justify-end gap-2">
							<Button variant="ghost" onClick={() => setNewName(null)}>
								Cancel
							</Button>
							<SaveButton mutation={add} disabled={!newName.trim()}>
								Add section
							</SaveButton>
						</div>
					</form>
				</Modal>
			)}
			{removing && (
				<Modal
					className="w-full max-w-sm space-y-4 p-4"
					onClose={() => setRemoving(null)}
					onKeyDown={event => {
						if (event.key === 'Escape') setRemoving(null)
					}}
				>
					<h3 className="font-semibold text-ink [overflow-wrap:anywhere]">Remove {removing.name}?</h3>
					<p className="text-ink-muted text-sm">
						The recipe will keep the ingredients and steps outside the named sections.
					</p>
					<div className="flex justify-end gap-2">
						<Button autoFocus variant="ghost" onClick={() => setRemoving(null)}>
							Cancel
						</Button>
						<SaveButton
							variant="destructive"
							mutation={remove}
							onClick={() => remove.mutate({ id: removing.id })}
						>
							Remove section
						</SaveButton>
					</div>
				</Modal>
			)}
		</>
	)
}
