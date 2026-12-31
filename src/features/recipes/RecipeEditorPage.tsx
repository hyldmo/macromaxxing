import type { Recipe } from '@macromaxxing/db'
import { AlertTriangle, ArrowLeft, ChefHat, Eye, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button, CopyButton, Input, LinkButton, Modal, Spinner, Switch, TRPCError } from '~/components/ui'
import { useDocumentTitle, useUnsavedChanges, useUser } from '~/lib'
import { trpc } from '~/lib/trpc'
import { PortionPanel } from './components/PortionPanel'
import { RecipeImageUpload } from './components/RecipeImageUpload'
import { RecipeSections } from './components/RecipeSections'
import { RecipeTimes } from './components/RecipeTimes'
import { RecipeTotalsBar } from './components/RecipeTotalsBar'
import { useRecipeCalculations } from './hooks/useRecipeCalculations'
import { formatRecipe } from './utils/export'
import type { RecipeTimeValues } from './utils/format'

export function RecipeEditorPage() {
	const { id } = useParams<{ id: Recipe['id'] }>()
	const navigate = useNavigate()
	const isNew = !id
	const { user } = useUser()
	const userId = user?.id

	const utils = trpc.useUtils()
	const recipeQuery = trpc.recipe.get.useQuery({ id: id! }, { enabled: !!id })
	const isOwner = recipeQuery.data?.userId === userId

	const createMutation = trpc.recipe.create.useMutation({
		onSuccess: data => {
			if (data) navigate(`/recipes/${data.id}`, { replace: true })
		}
	})
	const updateMutation = trpc.recipe.update.useMutation({
		scope: id ? { id } : undefined,
		onSuccess: recipe => {
			utils.recipe.get.setData({ id: recipe.id }, recipe)
			utils.recipe.list.invalidate()
		}
	})

	const deleteMutation = trpc.recipe.delete.useMutation({
		onSuccess: () => navigate('/recipes', { replace: true })
	})

	const [name, setName] = useState('')
	const [newTimes, setNewTimes] = useState<RecipeTimeValues>({ prepMinutes: null, cookMinutes: null })
	useDocumentTitle(name || (isNew ? 'New Recipe' : 'Recipe'))
	const [showPublishWarning, setShowPublishWarning] = useState(false)
	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

	useEffect(() => {
		setName(recipeQuery.data?.name ?? '')
	}, [recipeQuery.data?.name])

	const hasDraft = name.trim() !== '' || newTimes.prepMinutes != null || newTimes.cookMinutes != null
	useUnsavedChanges(isNew && hasDraft && !createMutation.isPending && !createMutation.isSuccess)

	const calculations = useRecipeCalculations(recipeQuery.data)

	const ingredients = recipeQuery.data?.recipeIngredients.map(ri => ({
		name: ri.subrecipe?.name ?? ri.ingredient?.name ?? '',
		grams: ri.amountGrams
	}))

	const hasIngredients = (recipeQuery.data?.recipeIngredients.length ?? 0) > 0
	const instructions = [
		...(recipeQuery.data?.sections ?? []).map(section => section.instructions),
		recipeQuery.data?.instructions
	]
		.filter(Boolean)
		.join('\n\n')

	function handleCreate() {
		if (!name.trim()) return
		createMutation.mutate({ name: name.trim(), ...newTimes })
	}

	function handleTimeChange(change: Partial<RecipeTimeValues>) {
		if (isNew) setNewTimes(times => ({ ...times, ...change }))
		else if (isOwner) updateMutation.mutate({ id, ...change })
	}

	function handleNameBlur() {
		if (id && isOwner && name.trim() && name.trim() !== recipeQuery.data?.name) {
			updateMutation.mutate({ id, name: name.trim() })
		}
	}

	function handleCookedWeightChange(value: number | null) {
		if (id && isOwner) updateMutation.mutate({ id, cookedWeight: value })
	}

	function handleDiscardedFatChange(value: number | null) {
		if (id && isOwner) updateMutation.mutate({ id, discardedFat: value })
	}

	function handlePortionSizeChange(value: number | null) {
		if (id && isOwner) updateMutation.mutate({ id, portionSize: value })
	}

	if (!isNew && recipeQuery.isLoading) {
		return (
			<div className="flex justify-center py-12">
				<Spinner />
			</div>
		)
	}

	return (
		<div className="space-y-3">
			<div className="flex items-center gap-3 max-sm:flex-wrap">
				<Link to="/recipes">
					<Button variant="ghost" size="icon">
						<ArrowLeft className="size-4" />
					</Button>
				</Link>
				{isOwner || isNew ? (
					<Input
						placeholder="Recipe name"
						aria-label="Recipe name"
						value={name}
						onChange={e => setName(e.target.value)}
						onBlur={handleNameBlur}
						onKeyDown={e => {
							if (e.key === 'Enter' && isNew) handleCreate()
						}}
						className="min-w-0 flex-1 border-none bg-transparent p-0 font-semibold text-base text-ink placeholder:text-ink-faint focus-visible:ring-0 sm:text-lg"
					/>
				) : (
					<h1 className="min-w-0 flex-1 font-semibold text-ink text-lg [overflow-wrap:anywhere]">{name}</h1>
				)}
				{isNew && (
					<Button onClick={handleCreate} disabled={!name.trim() || createMutation.isPending}>
						Create
					</Button>
				)}
				{isOwner && (
					<div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:justify-end">
						{hasIngredients && (
							<LinkButton to={`/recipes/${id}/cook`} size="sm">
								<ChefHat className="size-4" />
								Cook
							</LinkButton>
						)}
						{calculations && <CopyButton getText={() => formatRecipe(recipeQuery.data!, calculations)} />}
						<label
							htmlFor="public-toggle"
							className="flex cursor-pointer items-center gap-2 text-ink-muted text-sm"
						>
							<span>Public</span>
							<Switch
								id="public-toggle"
								checked={!!recipeQuery.data?.isPublic}
								onChange={checked => {
									if (checked && recipeQuery.data?.sourceUrl) {
										setShowPublishWarning(true)
									} else {
										updateMutation.mutate({ id: id!, isPublic: checked })
									}
								}}
							/>
						</label>
						<Button variant="ghost" size="icon" onClick={() => setShowDeleteConfirm(true)}>
							<Trash2 className="size-4 text-destructive" />
						</Button>
					</div>
				)}
				{!(isNew || isOwner) && (
					<div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:justify-end">
						{hasIngredients && (
							<LinkButton to={`/recipes/${id}/cook`} size="sm">
								<ChefHat className="size-4" />
								Cook
							</LinkButton>
						)}
						{calculations && <CopyButton getText={() => formatRecipe(recipeQuery.data!, calculations)} />}
						<span className="flex items-center gap-1.5 text-ink-muted text-sm">
							<Eye className="size-4" />
							View only
						</span>
					</div>
				)}
			</div>

			{(isNew || recipeQuery.data) && (
				<RecipeTimes
					recipe={recipeQuery.data ?? newTimes}
					onChange={isNew || isOwner ? handleTimeChange : undefined}
				/>
			)}

			{recipeQuery.error && <TRPCError error={recipeQuery.error} />}
			{(createMutation.error || updateMutation.error) && (
				<TRPCError error={createMutation.error || updateMutation.error} />
			)}

			{!isNew && recipeQuery.data && calculations && (
				<div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
					<div className="flex flex-col gap-4 lg:order-last lg:flex-col-reverse lg:justify-end">
						{!isNew && recipeQuery.data && (
							<RecipeImageUpload
								recipeId={id!}
								image={recipeQuery.data.image}
								onImageChange={() => recipeQuery.refetch()}
								readOnly={!isOwner}
							/>
						)}
						<PortionPanel
							portion={calculations.portion}
							cookedWeight={recipeQuery.data.cookedWeight}
							rawTotal={calculations.totals.weight}
							discardedFat={recipeQuery.data.discardedFat}
							portionSize={recipeQuery.data.portionSize}
							effectiveCookedWeight={calculations.cookedWeight}
							onCookedWeightChange={isOwner ? handleCookedWeightChange : undefined}
							onDiscardedFatChange={isOwner ? handleDiscardedFatChange : undefined}
							onPortionSizeChange={isOwner ? handlePortionSizeChange : undefined}
							ingredients={isOwner ? ingredients : undefined}
							instructions={isOwner ? instructions : undefined}
						/>
					</div>

					{/* Left column: ingredients */}
					<div className="min-w-0 space-y-3">
						<RecipeSections key={recipeQuery.data.id} recipe={recipeQuery.data} readOnly={!isOwner}>
							{hasIngredients && (
								<RecipeTotalsBar
									totals={calculations.totals}
									consumed={calculations.consumed}
									discardedFat={recipeQuery.data.discardedFat}
								/>
							)}
						</RecipeSections>
					</div>
				</div>
			)}

			{showPublishWarning && (
				<Modal className="w-full max-w-sm p-4">
					<div className="mb-3 flex items-center gap-2">
						<AlertTriangle className="size-5 text-warning" />
						<h3 className="font-semibold text-ink">Publish imported recipe?</h3>
					</div>
					<p className="mb-4 text-ink-muted text-sm">
						This recipe was imported from an external source. Make sure you have permission to share it
						publicly.
					</p>
					<div className="flex justify-end gap-2">
						<Button variant="ghost" onClick={() => setShowPublishWarning(false)}>
							Cancel
						</Button>
						<Button
							onClick={() => {
								updateMutation.mutate({ id: id!, isPublic: true })
								setShowPublishWarning(false)
							}}
						>
							Publish anyway
						</Button>
					</div>
				</Modal>
			)}

			{showDeleteConfirm && (
				<Modal className="w-full max-w-sm p-4">
					<div className="mb-3 flex items-center gap-2">
						<Trash2 className="size-5 text-destructive" />
						<h3 className="font-semibold text-ink">Delete recipe?</h3>
					</div>
					<p className="mb-4 text-ink-muted text-sm">
						This will permanently delete <strong>{recipeQuery.data?.name}</strong> and all its ingredients.
						This action cannot be undone.
					</p>
					<div className="flex justify-end gap-2">
						<Button variant="ghost" onClick={() => setShowDeleteConfirm(false)}>
							Cancel
						</Button>
						<Button
							variant="destructive"
							disabled={deleteMutation.isPending}
							onClick={() => deleteMutation.mutate({ id: id! })}
						>
							{deleteMutation.isPending ? 'Deleting...' : 'Delete'}
						</Button>
					</div>
				</Modal>
			)}
		</div>
	)
}
