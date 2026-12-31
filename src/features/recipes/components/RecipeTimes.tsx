import { Clock } from 'lucide-react'
import { useState } from 'react'
import { NumberInput } from '~/components/ui'
import { formatRecipeTimes, type RecipeTimeValues } from '../utils/format'

interface RecipeTimesProps {
	recipe: RecipeTimeValues
	onChange?: (change: Partial<RecipeTimeValues>) => void
}

export function RecipeTimes({ recipe, onChange }: RecipeTimesProps) {
	const [error, setError] = useState('')
	if (!onChange) {
		const times = formatRecipeTimes(recipe)
		return times ? (
			<p className="flex items-center gap-1.5 text-pretty text-ink-muted text-xs tabular-nums">
				<Clock className="size-3.5 shrink-0" aria-hidden />
				{times}
			</p>
		) : null
	}

	const { prepMinutes, cookMinutes } = recipe
	return (
		<div className="space-y-1">
			<div className="flex items-end gap-3">
				{(['prepMinutes', 'cookMinutes'] as const).map(field => {
					const label = field === 'prepMinutes' ? 'Prep time' : 'Cook time'
					return (
						<div key={field} className="min-w-0 space-y-1 text-ink-muted text-xs">
							<span className="block">{label}</span>
							<div className="flex items-center gap-1">
								<NumberInput
									aria-label={`${label} in minutes`}
									className="w-18 min-w-0"
									step={1}
									value={recipe[field] ?? ''}
									onKeyDown={event => {
										if (event.key === 'Enter') event.currentTarget.blur()
									}}
									onBlur={event => {
										const raw = event.currentTarget.value.trim()
										const minutes = raw ? Number(raw) : null
										if (minutes !== null && (!Number.isSafeInteger(minutes) || minutes < 0)) {
											setError(`${label} must be a whole number of minutes, starting at 0.`)
											return
										}
										setError('')
										if (minutes !== recipe[field]) onChange({ [field]: minutes })
									}}
								/>
								min
							</div>
						</div>
					)
				})}
				{prepMinutes != null && cookMinutes != null && (
					<div className="shrink-0 text-ink-muted text-xs">
						Total
						<p className="mt-1 flex h-8 items-center gap-1">
							<span className="font-mono font-semibold text-ink text-sm">
								{prepMinutes + cookMinutes}
							</span>{' '}
							min
						</p>
					</div>
				)}
			</div>
			{error && (
				<p role="alert" className="text-destructive text-xs">
					{error}
				</p>
			)}
		</div>
	)
}
