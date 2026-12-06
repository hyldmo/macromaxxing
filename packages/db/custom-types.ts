import { text } from 'drizzle-orm/sqlite-core'
import { startCase } from 'es-toolkit'
import { TypeID, typeid } from 'typeid-js'
import { z } from 'zod'

export type Nullable<T> = T | null | undefined
// Defines the strict TS type: e.g. "ing_01h2x..."
export type TypeIDString<T extends string> = `${T}_${string}`

// Typed ID column using text with branded type (compatible with drizzle-zod)
export const typeidCol = <T extends string>(_prefix: T) => {
	return (name: string) => text(name).$type<TypeIDString<T>>()
}

// Helper to generate a default value
export const newId = <T extends string>(prefix: T) => typeid(prefix).toString() as TypeIDString<T>

// Use templateLiteral so Zod can emit proper JSON Schema (required by MCP tool
// registration). z.custom() has no JSON Schema representation and throws at
// conversion time.
export const zodTypeID = <T extends string>(prefix: T) => z.templateLiteral([prefix, '_', z.string()])

/** Strict parser for IDs accepted from clients that can create durable work. */
export const strictZodTypeID = <T extends string>(prefix: T) =>
	zodTypeID(prefix).refine(value => {
		try {
			return TypeID.fromString(value, prefix).toString() === value
		} catch {
			return false
		}
	}, `Expected a canonical ${prefix} TypeID`)

/** Providers the user pastes an API key for. */
export type ApiKeyProvider = z.infer<typeof zApiKeyProvider>
export const zApiKeyProvider = z.enum(['gemini', 'openai', 'anthropic'])
/**
 * `chatgpt` runs on the user's ChatGPT plan through Sign in with ChatGPT: an OAuth grant held in
 * `chatgpt_connections`, not a key in `user_settings.ai_api_key`.
 */
export type AiProvider = z.infer<typeof zAiProvider>
export const zAiProvider = z.enum([...zApiKeyProvider.options, 'chatgpt'])
export const AI_PROVIDER_OPTIONS = zAiProvider.options.map(p => ({
	value: p,
	label: p === 'chatgpt' ? 'ChatGPT plan' : startCase(p)
}))
/** How a Sign in with ChatGPT round trip ended, as `POST /api/chatgpt/complete` reports it. */
export type ChatGPTConnectResult = z.infer<typeof zChatGPTConnectResult>
export const zChatGPTConnectResult = z.enum([
	'connected',
	'denied',
	'expired',
	'wrong_account',
	'not_granted',
	'no_models',
	'failed'
])

export const ingredientSource = z.enum(['manual', 'ai', 'usda', 'openfoodfacts', 'label'])
export type IngredientSource = z.infer<typeof ingredientSource>

/**
 * `recipe` = cooked from components, `premade` = a packaged product read off its label,
 * `ingredient` = a single library ingredient wrapped so it can be dropped into a meal plan
 * (1 portion = 100g). Only the first two are things a user authored, so the recipe list hides
 * `ingredient`.
 */
export const recipeType = z.enum(['recipe', 'premade', 'ingredient'])
export type RecipeType = z.infer<typeof recipeType>

/**
 * `YYYY-MM-DD` of the Monday a meal plan's weekday slots fall on.
 *
 * A date key rather than an epoch because the Monday is derived in the user's local time
 * (`getWeekStart`): storing that as a number bakes the client's timezone into a column the server
 * and MCP tools read back with no timezone to interpret it in.
 */
export const zWeekStart = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
export type WeekStart = z.infer<typeof zWeekStart>

export const sex = z.enum(['male', 'female'])
export type Sex = z.infer<typeof sex>

export const setMode = z.enum(['working', 'warmup', 'backoff', 'full'])
export type SetMode = z.infer<typeof setMode>
export type SetType = Exclude<SetMode, 'full'>

export const restNotificationStatus = z.enum(['scheduled', 'sending', 'sent', 'cancelled', 'expired', 'failed'])
export type RestNotificationStatus = z.infer<typeof restNotificationStatus>

export type HttpsUrl = `https://${string}`
export type ImageSource = HttpsUrl | TypeIDString<'rcp'>

export const zImageSource = z.union([z.templateLiteral(['https://', z.string()]), zodTypeID('rcp')])

export const trainingGoal = z.enum(['hypertrophy', 'strength'])
export type TrainingGoal = z.infer<typeof trainingGoal>

export const nutritionGoal = z.enum(['cut', 'maintain', 'bulk', 'custom'])
export type NutritionGoal = z.infer<typeof nutritionGoal>

export const activityLevel = z.enum(['sedentary', 'light', 'moderate', 'active', 'very_active'])
export type ActivityLevel = z.infer<typeof activityLevel>

/**
 * What the user stores: a fixed bracket, or `auto` — resolved from logged training frequency
 * (`resolveActivityLevel` in nutrition.ts). `auto` is deliberately NOT part of `ActivityLevel`
 * so `ACTIVITY_MULTIPLIER` stays total — it has no multiplier of its own, it has to be resolved.
 */
export const activitySetting = z.enum(['auto', ...activityLevel.options])
export type ActivitySetting = z.infer<typeof activitySetting>

export const exerciseType = z.enum(['compound', 'isolation'])
export type ExerciseType = z.infer<typeof exerciseType>

export const fatigueTier = z.literal([1, 2, 3, 4])
export type FatigueTier = z.infer<typeof fatigueTier>

export const EQUIPMENT = [
	// Free weights
	'barbell',
	'ez_bar',
	'trap_bar',
	'dumbbell',
	'kettlebell',
	// Racks & benches
	'squat_rack',
	'bench_flat',
	'bench_adjustable',
	'preacher_bench',
	'smith_machine',
	// Cables
	'cable_station',
	'lat_pulldown',
	// Machines
	'pec_deck',
	'chest_press_machine',
	'shoulder_press_machine',
	'chest_supported_row',
	'leg_press',
	'hack_squat',
	'leg_curl_machine',
	'leg_extension_machine',
	'calf_machine',
	'hip_thrust_machine',
	'back_extension',
	// Rig & bodyweight
	'pullup_bar',
	'dip_station',
	'suspension_trainer',
	'resistance_band',
	// Conditioning
	'sled',
	'battle_ropes',
	'boxing_bag',
	// Cardio
	'rowing_machine',
	'ski_erg',
	'air_bike',
	'spin_bike',
	'treadmill',
	'stair_climber'
] as const

export type Equipment = (typeof EQUIPMENT)[number]

export const MUSCLE_GROUPS = [
	'chest',
	'upper_back',
	'lats',
	'front_delts',
	'side_delts',
	'rear_delts',
	'biceps',
	'triceps',
	'forearms',
	'quads',
	'hamstrings',
	'glutes',
	'calves',
	'core'
] as const

export type MuscleGroup = (typeof MUSCLE_GROUPS)[number]
