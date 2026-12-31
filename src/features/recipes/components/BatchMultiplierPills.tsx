import { type FC, useRef, useState } from 'react'
import { NumberInput } from '~/components/ui'
import { cn } from '~/lib'

export interface BatchMultiplierPillsProps {
	value: number
	onChange: (value: number) => void
	/** When set, pills show portion counts instead of batch multipliers */
	portionMode?: boolean
	/** The recipe's own count. Its pill stays after you pick another one, so the row does not shift */
	base?: number
}

const BATCH_PRESETS = [1, 2, 3, 4]
const PORTION_PRESETS = [1, 2, 4, 8, 12]

export const BatchMultiplierPills: FC<BatchMultiplierPillsProps> = ({ value, onChange, portionMode, base }) => {
	const [showCustom, setShowCustom] = useState(false)
	const inputRef = useRef<HTMLInputElement>(null)
	const presets = portionMode ? PORTION_PRESETS : BATCH_PRESETS
	const options = base === undefined || presets.includes(base) ? presets : [...presets, base].sort((a, b) => a - b)

	return (
		<div className="flex items-center gap-2">
			{options.map(n => (
				<button
					key={n}
					type="button"
					onClick={() => {
						onChange(n)
						setShowCustom(false)
					}}
					className={cn(
						'flex size-10 items-center justify-center rounded-full font-mono font-semibold text-sm transition-colors',
						value === n
							? 'bg-accent text-surface-0'
							: 'border border-edge bg-surface-1 text-ink-muted hover:bg-surface-2'
					)}
				>
					{portionMode ? n : <>{n}&times;</>}
				</button>
			))}
			{showCustom ? (
				<NumberInput
					ref={inputRef}
					className="w-16"
					min={1}
					step={1}
					value={value}
					autoFocus
					onChange={e => {
						const n = Number.parseFloat(e.target.value)
						if (!Number.isNaN(n) && n >= 1) onChange(n)
					}}
					onBlur={() => {
						if (options.includes(value)) setShowCustom(false)
					}}
				/>
			) : (
				<button
					type="button"
					onClick={() => setShowCustom(true)}
					className="flex size-10 items-center justify-center rounded-full border border-edge bg-surface-1 font-mono text-ink-muted text-sm transition-colors hover:bg-surface-2"
				>
					&hellip;
				</button>
			)}
		</div>
	)
}
