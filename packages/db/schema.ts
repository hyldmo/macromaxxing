import { sql } from 'drizzle-orm'
import {
	type AnySQLiteColumn,
	check,
	index,
	integer,
	real,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core'
import {
	type ActivitySetting,
	type AiProvider,
	type Equipment,
	type ExerciseType,
	type FatigueTier,
	type ImageSource,
	type MuscleGroup,
	type NutritionGoal,
	newId,
	type RestNotificationStatus,
	type SetMode,
	type SetType,
	type Sex,
	type TrainingGoal,
	typeidCol,
	type WeekStart
} from './custom-types'

export const users = sqliteTable('users', {
	id: text('id').primaryKey(), // Clerk user ID (user_xxx)
	email: text('email').notNull().unique(),
	lastPushSubscriptionAt: integer('last_push_subscription_at'),
	lastRestAlertTestAt: integer('last_rest_alert_test_at'),
	lastRestAlertScheduledAt: integer('last_rest_alert_scheduled_at'),
	lastRestAlertCancelledAt: integer('last_rest_alert_cancelled_at'),
	createdAt: integer('created_at').notNull()
})

export const userSettings = sqliteTable('user_settings', {
	userId: text('user_id')
		.primaryKey()
		.references(() => users.id),
	aiProvider: text('ai_provider').notNull().$type<AiProvider>(),
	aiApiKey: text('ai_api_key').notNull(), // AES-GCM encrypted
	aiKeyIv: text('ai_key_iv').notNull(), // IV for decryption
	aiModel: text('ai_model').notNull(),
	batchLookups: integer('batch_lookups', { mode: 'boolean' }).notNull().default(false),
	modelFallback: integer('model_fallback', { mode: 'boolean' }).notNull().default(false),
	heightCm: real('height_cm'),
	weightKg: real('weight_kg'),
	age: integer('age'),
	sex: text('sex').notNull().default('male').$type<Sex>(),
	// 'auto' resolves from logged session frequency on read — no schema change, the column is plain text.
	activityLevel: text('activity_level').$type<ActivitySetting>(),
	// null = no targets set. cut/maintain/bulk derive from the body profile (resolveMacroTargets
	// in nutrition.ts); only `custom` reads the target_* columns below.
	nutritionGoal: text('nutrition_goal').$type<NutritionGoal>(),
	targetKcal: real('target_kcal'),
	targetProtein: real('target_protein'),
	targetCarbs: real('target_carbs'),
	targetFat: real('target_fat'),
	targetFiber: real('target_fiber'),
	activeProgramId: typeidCol('wpr')('active_program_id').references((): AnySQLiteColumn => workoutPrograms.id, {
		onDelete: 'set null'
	})
})

export const apiTokens = sqliteTable(
	'api_tokens',
	{
		id: typeidCol('atok')('id')
			.primaryKey()
			.$defaultFn(() => newId('atok')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		name: text('name').notNull(),
		tokenHash: text('token_hash').notNull().unique(),
		lastUsedAt: integer('last_used_at'),
		createdAt: integer('created_at').notNull()
	},
	t => [index('api_tokens_user_id_idx').on(t.userId), uniqueIndex('api_tokens_hash_idx').on(t.tokenHash)]
)

/**
 * A user's Sign in with ChatGPT grant for plan usage. One per user: connecting again replaces it.
 * The access token lives one hour and the refresh token rotates on every refresh, so a refresh must
 * run once per grant at a time. `refreshLockedUntil` is that lease (see workers/functions/lib/chatgpt.ts).
 */
export const chatgptConnections = sqliteTable('chatgpt_connections', {
	userId: text('user_id')
		.primaryKey()
		.references(() => users.id),
	/** ID token `sub`: the ChatGPT account the grant belongs to. */
	subject: text('subject').notNull(),
	/** Only a verified email from the ID token; shown in Settings. */
	email: text('email'),
	/** AES-GCM encrypted JSON `{ accessToken, refreshToken }`. */
	tokens: text('tokens').notNull(),
	tokensIv: text('tokens_iv').notNull(),
	accessTokenExpiresAt: integer('access_token_expires_at').notNull(),
	/** Model slug from the account's own `/v1/models` catalog. */
	model: text('model').notNull(),
	refreshLockedUntil: integer('refresh_locked_until'),
	createdAt: integer('created_at').notNull(),
	updatedAt: integer('updated_at').notNull()
})

export const pushSubscriptions = sqliteTable(
	'push_subscriptions',
	{
		id: typeidCol('psb')('id')
			.primaryKey()
			.$defaultFn(() => newId('psb')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		endpoint: text('endpoint').notNull(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	t => [
		index('push_subscriptions_user_id_idx').on(t.userId),
		uniqueIndex('push_subscriptions_endpoint_idx').on(t.endpoint)
	]
)

export const ingredients = sqliteTable(
	'ingredients',
	{
		id: typeidCol('ing')('id')
			.primaryKey()
			.$defaultFn(() => newId('ing')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		name: text('name').notNull(),
		protein: real('protein').notNull(), // per 100g raw
		carbs: real('carbs').notNull(),
		fat: real('fat').notNull(),
		kcal: real('kcal').notNull(),
		fiber: real('fiber').notNull(),
		density: real('density'), // g/ml, for volume conversions (null for solids)
		sourceId: text('source_id'), // external record id: USDA fdcId (as text) or OFF barcode; null for manual/ai
		source: text('source').notNull(), // 'manual' | 'ai' | 'usda' | 'openfoodfacts' | 'label'
		/** Product page a label was read off. `getSourceUrl` covers usda/openfoodfacts; this holds the rest. */
		sourceUrl: text('source_url'),
		createdAt: integer('created_at').notNull()
	},
	t => [index('ingredients_user_id_idx').on(t.userId)]
)

export const ingredientUnits = sqliteTable('ingredient_units', {
	id: typeidCol('inu')('id')
		.primaryKey()
		.$defaultFn(() => newId('inu')),
	ingredientId: typeidCol('ing')('ingredient_id')
		.notNull()
		.references(() => ingredients.id, { onDelete: 'cascade' }),
	name: text('name').notNull(), // 'tbsp', 'scoop', 'pcs', 'medium'
	grams: real('grams').notNull(), // Grams per 1 unit
	isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false), // Default unit for this ingredient
	source: text('source').notNull(), // 'usda' | 'ai' | 'manual'
	createdAt: integer('created_at').notNull()
})

export const recipes = sqliteTable(
	'recipes',
	{
		id: typeidCol('rcp')('id')
			.primaryKey()
			.$defaultFn(() => newId('rcp')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		name: text('name').notNull(),
		instructions: text('instructions'),
		prepMinutes: integer('prep_minutes'),
		cookMinutes: integer('cook_minutes'),
		cookedWeight: real('cooked_weight'), // nullable, null = use raw total
		discardedFat: real('discarded_fat'), // grams of rendered fat left in the pan, subtracted from totals (null = none)
		portionSize: real('portion_size'), // null = entire dish is 1 portion
		isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(false),
		sourceUrl: text('source_url'), // URL the recipe was imported from (null = manual/text)
		image: text('image').$type<ImageSource>(),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	t => [index('recipes_user_id_idx').on(t.userId)]
)

export const recipeSections = sqliteTable(
	'recipe_sections',
	{
		id: typeidCol('rcs')('id')
			.primaryKey()
			.$defaultFn(() => newId('rcs')),
		recipeId: typeidCol('rcp')('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		instructions: text('instructions'),
		sortOrder: integer('sort_order').notNull()
	},
	t => [index('recipe_sections_recipe_id_idx').on(t.recipeId)]
)

export const recipeIngredients = sqliteTable(
	'recipe_ingredients',
	{
		id: typeidCol('rci')('id')
			.primaryKey()
			.$defaultFn(() => newId('rci')),
		recipeId: typeidCol('rcp')('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		sectionId: typeidCol('rcs')('section_id').references(() => recipeSections.id, { onDelete: 'set null' }),
		ingredientId: typeidCol('ing')('ingredient_id').references(() => ingredients.id), // null when subrecipe
		subrecipeId: typeidCol('rcp')('subrecipe_id').references(() => recipes.id), // null when ingredient
		amountGrams: real('amount_grams').notNull(),
		displayUnit: text('display_unit'), // 'scoop' | 'tbsp' | 'portions' | NULL (grams)
		displayAmount: real('display_amount'), // 2 | NULL
		preparation: text('preparation'), // "minced", "finely chopped", etc.
		sortOrder: integer('sort_order').notNull()
	},
	t => [index('recipe_ingredients_recipe_id_idx').on(t.recipeId)]
)

// A Mon–Sun grid of meals: a plan when its week is ahead, a log once the week has passed
export const mealPlans = sqliteTable(
	'meal_plans',
	{
		id: typeidCol('mpl')('id')
			.primaryKey()
			.$defaultFn(() => newId('mpl')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		/** Optional label; null reads as its week number ("Week 32") — see `mealPlanLabel`. */
		name: text('name'),
		/** Monday (`YYYY-MM-DD`) this plan's `dayOfWeek` slots fall on; null = reusable template. */
		weekStart: text('week_start').$type<WeekStart>(),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	t => [index('meal_plans_user_id_idx').on(t.userId)]
)

// Inventory: recipes added to a plan's pool
export const mealPlanInventory = sqliteTable(
	'meal_plan_inventory',
	{
		id: typeidCol('mpi')('id')
			.primaryKey()
			.$defaultFn(() => newId('mpi')),
		mealPlanId: typeidCol('mpl')('meal_plan_id')
			.notNull()
			.references(() => mealPlans.id, { onDelete: 'cascade' }),
		// Exactly one of these is set. A bare ingredient used to be wrapped in a hidden
		// `type: 'ingredient'` recipe so this column could stay non-null; that wrapper duplicated
		// the ingredient row, hid itself from every list, and encoded the amount as hectograms.
		// The union lives here and in `toInventoryItem` (workers/lib/inventory.ts). Nothing
		// downstream branches on it.
		recipeId: typeidCol('rcp')('recipe_id').references(() => recipes.id),
		ingredientId: typeidCol('ing')('ingredient_id').references(() => ingredients.id),
		/** For an ingredient row, one portion is `INGREDIENT_PORTION_GRAMS` (100 g). */
		totalPortions: real('total_portions').notNull(),
		createdAt: integer('created_at').notNull()
	},
	t => [
		index('meal_plan_inventory_meal_plan_id_idx').on(t.mealPlanId),
		check('meal_plan_inventory_one_target', sql`(${t.recipeId} is null) <> (${t.ingredientId} is null)`)
	]
)

// Allocated meal slots (references inventory, not recipe directly)
export const mealPlanSlots = sqliteTable(
	'meal_plan_slots',
	{
		id: typeidCol('mps')('id')
			.primaryKey()
			.$defaultFn(() => newId('mps')),
		inventoryId: typeidCol('mpi')('inventory_id')
			.notNull()
			.references(() => mealPlanInventory.id, { onDelete: 'cascade' }),
		dayOfWeek: integer('day_of_week').notNull(), // 0=Mon, 6=Sun
		slotIndex: integer('slot_index').notNull(), // 0, 1, 2, 3...
		portions: real('portions').notNull().default(1), // Fractional allowed (0.5, 1.5)
		// What the user actually typed, so the card can read back "2 small" instead of "0.76".
		// `portions` stays the truth every macro path multiplies by; these two only decide how it
		// renders and what one tap of the stepper means. Null on recipe slots and on gram-measured
		// logs, where the portion count already reads correctly. Same split as
		// `recipeIngredients.displayUnit/displayAmount`.
		displayAmount: real('display_amount'),
		displayUnit: text('display_unit'),
		createdAt: integer('created_at').notNull()
	},
	t => [index('meal_plan_slots_inventory_id_idx').on(t.inventoryId)]
)

// ─── Workout Tracking ────────────────────────────────────────────────

export const locations = sqliteTable(
	'locations',
	{
		id: typeidCol('loc')('id')
			.primaryKey()
			.$defaultFn(() => newId('loc')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		name: text('name').notNull(),
		createdAt: integer('created_at').notNull()
	},
	t => [index('locations_user_id_idx').on(t.userId), uniqueIndex('locations_user_name_idx').on(t.userId, t.name)]
)

export const locationEquipment = sqliteTable(
	'location_equipment',
	{
		id: typeidCol('leq')('id')
			.primaryKey()
			.$defaultFn(() => newId('leq')),
		locationId: typeidCol('loc')('location_id')
			.notNull()
			.references(() => locations.id, { onDelete: 'cascade' }),
		equipment: text('equipment').notNull().$type<Equipment>()
	},
	t => [
		index('location_equipment_location_id_idx').on(t.locationId),
		uniqueIndex('location_equipment_unique_idx').on(t.locationId, t.equipment)
	]
)

export const exercises = sqliteTable(
	'exercises',
	{
		id: typeidCol('exc')('id')
			.primaryKey()
			.$defaultFn(() => newId('exc')),
		userId: text('user_id').references(() => users.id), // null = system exercise
		name: text('name').notNull(),
		type: text('type').notNull().$type<ExerciseType>(),
		fatigueTier: integer('fatigue_tier').notNull().default(2).$type<FatigueTier>(),
		strengthRepsMin: integer('strength_reps_min'),
		strengthRepsMax: integer('strength_reps_max'),
		hypertrophyRepsMin: integer('hypertrophy_reps_min'),
		hypertrophyRepsMax: integer('hypertrophy_reps_max'),
		/** 0 = absolute load; >0 = bodyweight fraction (weight field = added kg only) */
		bwMultiplier: real('bw_multiplier').notNull().default(0),
		createdAt: integer('created_at').notNull()
	},
	t => [
		uniqueIndex('exercises_name_system_idx').on(t.name).where(sql`user_id IS NULL`),
		uniqueIndex('exercises_name_user_idx').on(t.name, t.userId).where(sql`user_id IS NOT NULL`)
	]
)

export const exerciseMuscles = sqliteTable('exercise_muscles', {
	id: typeidCol('exm')('id')
		.primaryKey()
		.$defaultFn(() => newId('exm')),
	exerciseId: typeidCol('exc')('exercise_id')
		.notNull()
		.references(() => exercises.id, { onDelete: 'cascade' }),
	muscleGroup: text('muscle_group').notNull().$type<MuscleGroup>(),
	intensity: real('intensity').notNull() // 0.0-1.0
})

export const exerciseEquipment = sqliteTable(
	'exercise_equipment',
	{
		id: typeidCol('exq')('id')
			.primaryKey()
			.$defaultFn(() => newId('exq')),
		exerciseId: typeidCol('exc')('exercise_id')
			.notNull()
			.references(() => exercises.id, { onDelete: 'cascade' }),
		equipment: text('equipment').notNull().$type<Equipment>()
	},
	t => [
		index('exercise_equipment_exercise_id_idx').on(t.exerciseId),
		uniqueIndex('exercise_equipment_unique_idx').on(t.exerciseId, t.equipment)
	]
)

export const exerciseGuides = sqliteTable(
	'exercise_guides',
	{
		id: typeidCol('egd')('id')
			.primaryKey()
			.$defaultFn(() => newId('egd')),
		exerciseId: typeidCol('exc')('exercise_id')
			.notNull()
			.references(() => exercises.id, { onDelete: 'cascade' }),
		description: text('description').notNull(),
		cues: text('cues').notNull(), // JSON-encoded string[] — form cues
		pitfalls: text('pitfalls'), // JSON-encoded string[] | null — common technique pitfalls
		updatedAt: integer('updated_at').notNull()
	},
	t => [uniqueIndex('exercise_guides_exercise_id_idx').on(t.exerciseId)]
)

export const workouts = sqliteTable(
	'workouts',
	{
		id: typeidCol('wkt')('id')
			.primaryKey()
			.$defaultFn(() => newId('wkt')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		name: text('name').notNull(),
		trainingGoal: text('training_goal').notNull().default('hypertrophy').$type<TrainingGoal>(),
		locationId: typeidCol('loc')('location_id').references(() => locations.id, { onDelete: 'set null' }),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	t => [index('workouts_user_id_idx').on(t.userId)]
)

export const workoutExercises = sqliteTable(
	'workout_exercises',
	{
		id: typeidCol('wke')('id')
			.primaryKey()
			.$defaultFn(() => newId('wke')),
		workoutId: typeidCol('wkt')('workout_id')
			.notNull()
			.references(() => workouts.id, { onDelete: 'cascade' }),
		exerciseId: typeidCol('exc')('exercise_id')
			.notNull()
			.references(() => exercises.id),
		sortOrder: integer('sort_order').notNull(),
		targetSets: integer('target_sets'), // null = use training goal default
		targetReps: integer('target_reps'), // null = use training goal default
		targetWeight: real('target_weight'), // null = find weight first session
		setMode: text('set_mode').notNull().default('warmup').$type<SetMode>(),
		trainingGoal: text('training_goal').$type<TrainingGoal>(), // null = use workout-level goal
		supersetGroup: integer('superset_group'), // null = standalone, same int = grouped
		note: text('note'), // per-template exercise note, shown in timer mode
		createdAt: integer('created_at').notNull()
	},
	t => [index('workout_exercises_workout_id_idx').on(t.workoutId)]
)

export const strengthStandards = sqliteTable('strength_standards', {
	id: typeidCol('ssr')('id')
		.primaryKey()
		.$defaultFn(() => newId('ssr')),
	compoundId: typeidCol('exc')('compound_id')
		.notNull()
		.references(() => exercises.id),
	isolationId: typeidCol('exc')('isolation_id')
		.notNull()
		.references(() => exercises.id),
	maxRatio: real('max_ratio').notNull(),
	createdAt: integer('created_at').notNull()
})

export const workoutSessions = sqliteTable(
	'workout_sessions',
	{
		id: typeidCol('wks')('id')
			.primaryKey()
			.$defaultFn(() => newId('wks')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		workoutId: typeidCol('wkt')('workout_id').references(() => workouts.id), // null = legacy session
		locationId: typeidCol('loc')('location_id').references(() => locations.id, { onDelete: 'set null' }),
		name: text('name'),
		startedAt: integer('started_at').notNull(),
		completedAt: integer('completed_at'),
		notes: text('notes'),
		createdAt: integer('created_at').notNull()
	},
	t => [index('workout_sessions_user_id_idx').on(t.userId), index('workout_sessions_workout_id_idx').on(t.workoutId)]
)

export const sessionPlannedExercises = sqliteTable(
	'session_planned_exercises',
	{
		id: typeidCol('spe')('id')
			.primaryKey()
			.$defaultFn(() => newId('spe')),
		sessionId: typeidCol('wks')('session_id')
			.notNull()
			.references(() => workoutSessions.id, { onDelete: 'cascade' }),
		exerciseId: typeidCol('exc')('exercise_id')
			.notNull()
			.references(() => exercises.id),
		sortOrder: integer('sort_order').notNull(),
		targetSets: integer('target_sets'),
		targetReps: integer('target_reps'),
		targetWeight: real('target_weight'),
		setMode: text('set_mode').notNull().default('working').$type<SetMode>(),
		trainingGoal: text('training_goal').$type<TrainingGoal>(),
		supersetGroup: integer('superset_group'),
		createdAt: integer('created_at').notNull()
	},
	t => [index('session_planned_exercises_session_idx').on(t.sessionId)]
)

export const workoutLogs = sqliteTable(
	'workout_logs',
	{
		id: typeidCol('wkl')('id')
			.primaryKey()
			.$defaultFn(() => newId('wkl')),
		sessionId: typeidCol('wks')('session_id')
			.notNull()
			.references(() => workoutSessions.id, { onDelete: 'cascade' }),
		exerciseId: typeidCol('exc')('exercise_id')
			.notNull()
			.references(() => exercises.id),
		setNumber: integer('set_number').notNull(),
		setType: text('set_type').notNull().default('working').$type<SetType>(),
		weightKg: real('weight_kg').notNull(),
		reps: integer('reps').notNull(),
		rpe: real('rpe'), // 6-10
		failureFlag: integer('failure_flag', { mode: 'boolean' }).notNull().default(false),
		createdAt: integer('created_at').notNull()
	},
	t => [
		index('workout_logs_session_id_idx').on(t.sessionId),
		index('workout_logs_exercise_id_idx').on(t.exerciseId),
		index('workout_logs_exercise_session_idx').on(t.exerciseId, t.sessionId)
	]
)

export const restNotificationJobs = sqliteTable(
	'rest_notification_jobs',
	{
		id: typeidCol('rnj')('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		sessionId: typeidCol('wks')('session_id')
			.notNull()
			.references(() => workoutSessions.id, { onDelete: 'cascade' }),
		subscriptionId: typeidCol('psb')('subscription_id')
			.notNull()
			.references(() => pushSubscriptions.id, { onDelete: 'cascade' }),
		dueAt: integer('due_at').notNull(),
		expiresAt: integer('expires_at').notNull(),
		status: text('status').notNull().$type<RestNotificationStatus>(),
		queuedAt: integer('queued_at'),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	t => [
		index('rest_notification_jobs_user_id_idx').on(t.userId),
		index('rest_notification_jobs_session_id_idx').on(t.sessionId),
		index('rest_notification_jobs_subscription_id_idx').on(t.subscriptionId),
		check(
			'rest_notification_jobs_status_check',
			sql`${t.status} in ('scheduled', 'sending', 'sent', 'cancelled', 'expired', 'failed')`
		)
	]
)

export const workoutPrograms = sqliteTable(
	'workout_programs',
	{
		id: typeidCol('wpr')('id')
			.primaryKey()
			.$defaultFn(() => newId('wpr')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		name: text('name').notNull(),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: integer('created_at').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	t => [
		index('workout_programs_user_id_idx').on(t.userId),
		uniqueIndex('workout_programs_user_name_idx').on(t.userId, t.name)
	]
)

export const workoutProgramItems = sqliteTable(
	'workout_program_items',
	{
		id: typeidCol('wpi')('id')
			.primaryKey()
			.$defaultFn(() => newId('wpi')),
		programId: typeidCol('wpr')('program_id')
			.notNull()
			.references(() => workoutPrograms.id, { onDelete: 'cascade' }),
		workoutId: typeidCol('wkt')('workout_id')
			.notNull()
			.references(() => workouts.id, { onDelete: 'cascade' }),
		sortOrder: integer('sort_order').notNull(),
		createdAt: integer('created_at').notNull()
	},
	t => [
		index('workout_program_items_program_id_idx').on(t.programId),
		index('workout_program_items_workout_id_idx').on(t.workoutId)
	]
)

/**
 * "I did not do this one" — an event, on the same timeline as a completed session.
 * The program cycle anchors on whichever came last, so a skip moves "Up next" forward
 * and the next real session takes the anchor back with no cleanup.
 */
export const workoutSkips = sqliteTable(
	'workout_skips',
	{
		id: typeidCol('wsk')('id')
			.primaryKey()
			.$defaultFn(() => newId('wsk')),
		userId: text('user_id')
			.notNull()
			.references(() => users.id),
		workoutId: typeidCol('wkt')('workout_id')
			.notNull()
			.references(() => workouts.id, { onDelete: 'cascade' }),
		skippedAt: integer('skipped_at').notNull()
	},
	t => [index('workout_skips_user_id_idx').on(t.userId), index('workout_skips_workout_id_idx').on(t.workoutId)]
)

// ─── USDA Local Data ────────────────────────────────────────────────

export const usdaFoods = sqliteTable(
	'usda_foods',
	{
		fdcId: integer('fdc_id').primaryKey(),
		description: text('description').notNull(),
		dataType: text('data_type').notNull(), // 'foundation' | 'sr_legacy'
		protein: real('protein').notNull(), // per 100g
		carbs: real('carbs').notNull(),
		fat: real('fat').notNull(),
		kcal: real('kcal').notNull(),
		fiber: real('fiber').notNull(),
		density: real('density') // g/ml, calculated from volume portions during import
	},
	t => [index('usda_foods_description_idx').on(sql`lower(${t.description})`)]
)

export const usdaPortions = sqliteTable(
	'usda_portions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		fdcId: integer('fdc_id')
			.notNull()
			.references(() => usdaFoods.fdcId),
		name: text('name').notNull(), // normalized: 'cup', 'tbsp', 'pcs', etc.
		grams: real('grams').notNull(), // grams per 1 unit
		isVolume: integer('is_volume', { mode: 'boolean' }).notNull().default(false) // true = volume unit derived from density
	},
	t => [index('usda_portions_fdc_id_idx').on(t.fdcId)]
)
