import { keepPreviousData } from '@tanstack/react-query'
import { Import, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button, Card, Input, Select, Spinner, TRPCError } from '~/components/ui'
import { RecipeCard } from '~/features/recipes/components/RecipeCard'
import { RecipeImportDialog } from '~/features/recipes/components/RecipeImportDialog'
import { cn, prefetchRoute, readStoredValue, useDocumentTitle, usePersistentState, useUser } from '~/lib'
import { type RouterInput, trpc } from '~/lib/trpc'
import type { Route } from './+types/recipes._index'

type Filter = 'all' | 'mine'

type Sort = NonNullable<Extract<RouterInput['recipe']['list'], object>['sort']>
const sortOptions: Sort[] = ['recent', 'protein', 'carbs', 'fat', 'kcal', 'fiber', 'name']

const SORT_STORAGE_KEY = 'macromaxxing:recipeSort'
const isSort = (v: unknown): v is Sort => typeof v === 'string' && (sortOptions as string[]).includes(v)

/** One builder for the page and its loader, so the prefetch lands on the query key the page reads. */
const listInput = (search: string, filter: Filter, sort: Sort) => ({
	search: search.trim() || undefined,
	mine: filter === 'mine',
	sort
})

export const clientLoader = ({ request }: Route.ClientLoaderArgs) =>
	prefetchRoute(utils => [
		utils.recipe.list.prefetchInfinite(
			listInput(
				new URL(request.url).searchParams.get('search') ?? '',
				'all',
				readStoredValue(SORT_STORAGE_KEY, isSort, 'recent')
			)
		)
	])

export default function RecipeListPage() {
	useDocumentTitle('Recipes')
	const [searchParams, setSearchParams] = useSearchParams()
	const search = searchParams.get('search') ?? ''
	const setSearch = (value: string) => setSearchParams(value ? { search: value } : {}, { replace: true })
	const [debouncedSearch, setDebouncedSearch] = useState(search)
	const [filter, setFilter] = useState<Filter>('all')
	const [sort, setSort] = usePersistentState<Sort>(SORT_STORAGE_KEY, isSort, 'recent')
	const [showImport, setShowImport] = useState(false)
	const { user } = useUser()

	useEffect(() => {
		const timer = setTimeout(() => setDebouncedSearch(search), 300)
		return () => clearTimeout(timer)
	}, [search])

	// Each search/filter/sort is a new query key, so hold the last results rather than blanking to a spinner.
	const recipesQuery = trpc.recipe.list.useInfiniteQuery(listInput(debouncedSearch, filter, sort), {
		getNextPageParam: page => page.nextCursor,
		placeholderData: keepPreviousData
	})
	const recipes = recipesQuery.data?.pages.flatMap(page => page.items) ?? []
	const myRecipeCount = recipesQuery.data?.pages[0]?.mineCount ?? 0

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<h1 className="font-semibold text-ink">Recipes</h1>
					{user && (
						<div className="flex gap-1">
							<button
								type="button"
								onClick={() => setFilter('all')}
								className={cn(
									'rounded-full px-2.5 py-0.5 text-xs transition-colors',
									filter === 'all'
										? 'bg-accent text-white'
										: 'bg-surface-2 text-ink-muted hover:text-ink'
								)}
							>
								All
							</button>
							<button
								type="button"
								onClick={() => setFilter('mine')}
								className={cn(
									'rounded-full px-2.5 py-0.5 text-xs transition-colors',
									filter === 'mine'
										? 'bg-accent text-white'
										: 'bg-surface-2 text-ink-muted hover:text-ink'
								)}
							>
								Mine{myRecipeCount > 0 && ` (${myRecipeCount})`}
							</button>
						</div>
					)}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Select className="w-auto" value={sort} onChange={setSort} options={sortOptions} />
					{user && (
						<>
							<Button variant="outline" onClick={() => setShowImport(true)}>
								<Import className="size-4" />
								Import
							</Button>
							<Link to="/recipes/new">
								<Button>
									<Plus className="size-4" />
									New Recipe
								</Button>
							</Link>
						</>
					)}
				</div>
			</div>

			<div className="flex items-center gap-2">
				<Input placeholder="Search recipes..." value={search} onChange={e => setSearch(e.target.value)} />
			</div>

			{recipesQuery.isLoading && (
				<div className="flex justify-center py-12">
					<Spinner />
				</div>
			)}

			{recipesQuery.error && <TRPCError error={recipesQuery.error} />}

			{recipes.length === 0 && !recipesQuery.isLoading && (
				<Card className="py-12 text-center text-ink-faint">
					{search
						? 'No recipes match your search.'
						: filter === 'mine'
							? "You haven't created any recipes yet."
							: 'No recipes yet. Create the first one!'}
				</Card>
			)}

			<div className="grid gap-2">
				{recipes.map(recipe => (
					<RecipeCard key={recipe.id} recipe={recipe} isMine={recipe.userId === user?.id} />
				))}
			</div>
			{recipesQuery.hasNextPage && (
				<div className="flex justify-center">
					<Button
						variant="outline"
						onClick={() => recipesQuery.fetchNextPage()}
						disabled={recipesQuery.isFetchingNextPage}
					>
						{recipesQuery.isFetchingNextPage && <Spinner className="size-4" />}
						Load more
					</Button>
				</div>
			)}
			<RecipeImportDialog open={showImport} onClose={() => setShowImport(false)} />
		</div>
	)
}
