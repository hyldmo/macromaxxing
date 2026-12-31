# Macromaxxing

Recipe nutrition tracker for meal preppers. Track macros per portion.

## Code Style

- Indentation: tabs (not spaces) in all files
- Always use `yarn` (the workspace package manager) — never `npx` or `npm`

## Stack

- **Frontend:** React 19, Vite 7, Tailwind 4, tRPC, React Router 7 (framework mode, SPA-only via `ssr: false`), PWA (vite-plugin-pwa + Workbox)
- **Backend:** Cloudflare Pages Functions (Hono + tRPC), D1 (SQLite), R2 (images), Drizzle ORM
- **Auth:** Cookie-based via Clerk (Google/GitHub OAuth), user ID in context
- **AI:** Multi-provider (Gemini/OpenAI/Anthropic), BYOK, keys encrypted with AES-GCM; or the user's own ChatGPT plan via Sign in with ChatGPT

## Environments

- **Production:** https://macromaxxing.com (auto-deploys from `main` via Cloudflare Pages)

## Commands

```bash
yarn dev          # Full local dev (frontend + API + local D1)
yarn dev:web      # Frontend only (API_URL defaults to localhost:8788)
yarn dev:api      # API only (wrangler + local D1 on port 8788)
yarn dev:remote   # Frontend only (proxies to production API)
yarn build        # Build
yarn preview      # Preview build with local D1
yarn check        # Run ALL checks in parallel (lint + typecheck + test) — use this to verify changes
yarn fix          # Lint + format (Biome)
yarn generate:widget # Rebuild the MCP Apps widget bundle (runs automatically as part of `yarn generate`)
yarn db:generate  # Generate migration from schema
yarn db:migrate   # Apply migrations to local D1
yarn db:seed:usda # Import USDA Foundation + SR Legacy foods into local D1
yarn test         # Run tests (Vitest)
```

**Always run `yarn check` to verify changes.** Do not run lint, typecheck, or test separately.

Set `API_URL` env var to override the API proxy target (defaults to `http://localhost:8788`).

## Local Setup

**Authenticating as a specific user locally** (no Clerk sign-in needed) — two paths, both useful for
verifying multi-tenant behaviour, which is otherwise untestable since there's no route-level DB harness:

- **tRPC**: `X-Dev-User-Email: <email>` plus `CF-Connecting-IP: 127.0.0.1` (the header `authenticateRequest`
  gates the fallback on — a missing one must NOT count as dev, or the bypass goes live). Unknown emails get
  a `dev_*` user created on the spot, so two identities cost nothing.
- **MCP** (`/api/mcp`): `Authorization: Bearer <token>`. Mint one by inserting into `api_tokens` with
  `token_hash` = `printf '%s' "$RAW" | shasum -a 256`. Reaches any procedure carrying `.meta({ description })`.

Create `.dev.vars` for local secrets:

```bash
# Generate a secret: openssl rand -hex 32
ENCRYPTION_SECRET=your-32-byte-hex-secret
# Get from https://fdc.nal.usda.gov/api-key-signup/
USDA_API_KEY=your-usda-api-key
# Get from Clerk dashboard
CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
# Matching VAPID key pair for local rest-alert subscriptions and delivery
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
REST_ALERTS_ENABLED=true
# Sign in with ChatGPT client from platform.openai.com/oauth-apps (partner access only). Leave
# CHATGPT_CLIENT_ID unset and every ChatGPT surface stays hidden. The secret is omitted for a public client.
CHATGPT_CLIENT_ID=oaiapp_...
CHATGPT_CLIENT_SECRET=...
```

Create `.env.local` for frontend:

```bash
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
VITE_R2_BASE_URL=https://pub-xxx.r2.dev   # R2 public bucket URL (shared across all envs)
```

## Source Tree

```
src/
  root.tsx                                  # App shell: Layout (HTML doc + providers), Root (default), HydrateFallback, ErrorBoundary
  routes.ts                                 # flatRoutes() from @react-router/fs-routes
  routes/                                   # One file per URL. Each file is the page component (default export).
                                            #   For URLs that share a page (new + edit), the route file re-exports
                                            #   from features/ — see Routes below.
  index.css                                 # Design tokens + Tailwind
  lib/
    trpc.ts                                 # tRPC react-query client
    user.tsx                                # useUser() hook (Clerk)
    cn.ts                                   # cn() utility (clsx + twMerge)
    images.ts                               # getImageUrl, isExternalImage, getImageAttribution (R2/external URL)
    chart/                                  # scale.ts: shared SVG chart scale helpers (linear/log, ticks, padding)
    workouts/                               # Pure helpers: programCycle (pickNextWorkout), programLoad (computeProgramLoad), sets, etc.
                                            #   formulas.ts re-exports from @macromaxxing/db (shared with workers/)
  components/
    ui/                                     # Button, Input, NumberInput, Select, Switch, Card, Spinner, ReloadPrompt, etc.
    layout/Nav.tsx                           # Top nav + mobile bottom tabs + RestTimer
    layout/RootLayout.tsx                    # Shell: nav + <Outlet />
    ErrorBoundary.tsx
  features/                                 # Domain helpers: sub-components, hooks, utils. Single-URL page
                                            #   components live in routes/; pages shared across multiple URLs
                                            #   (RecipeEditor, ExerciseDetail, WorkoutTemplate, WorkoutSession,
                                            #   ProgramEditor) live here and the route files import them.
    legal/DocPage.tsx                     # DocPage/DocSection shell + SUPPORT_EMAIL for /privacy, /terms, /support
    landing/
      LandingPage.tsx                     # Signed-out home; composition of sections (used inline by routes/_index.tsx)
      components/                         # SectionShell, MonoLabel, BarcodeStrip, GridPaperBackground
      sections/                           # Hero, NumbersRail, PlateSection, RackSection, CycleSection (programs +
                                          #   technique guides), SignalSection (composes live RecentPRsList /
                                          #   StalledList / WeeklyVolumeChart / CalendarHeatmap / HistoryChart with
                                          #   mock data typed via ComponentProps<typeof X>), IntelligenceSection,
                                          #   HowItWorks, FaqSection, FooterCta (one file per section)
    recipes/
      RecipeEditorPage.tsx                  # Create/edit recipe (ingredients table, macros, portions). Shared by
                                            #   /recipes/new and /recipes/:id.
      components/                           # MacroRing, MacroBar, MacroReadout, MacroCell, RecipeIngredientTable,
                                            #   RecipeIngredientRow, RecipeSummaryRow, RecipeTotalsBar, PortionPanel,
                                            #   PortionSizeInput, CookedWeightInput, IngredientSearchInput,
                                            #   PreparationInput, RecipeImportDialog, PremadeDialog, RecipeCard,
                                            #   RecipeImageUpload, SubrecipeExpandedRows, HighlightedInstructions,
                                            #   BatchMultiplierPills, CookIngredientList, CookInstructionSteps,
                                            #   CookPortionSummary, RecipeSections, RecipeMethod, RecipeTimes
      hooks/useRecipeCalculations.ts        # Derives totals, per-portion, per-100g from ingredients + cooked weight
      utils/macros.ts                       # Re-export of @macromaxxing/db/macros (lives there so
                                            #   recipe.search can price a portion server-side)
      utils/format.ts                       # Number/unit formatting helpers
      utils/sections.ts                     # Groups ingredients with their steps for editing, cooking and copying
    ingredients/
      components/IngredientForm.tsx          # Add/edit ingredient form
      components/MacroInput.tsx              # Macro number input
    exercises/
      ExerciseDetailPage.tsx                # /exercises/:id (and /new): editor + history chart/table. Shared by both routes.
      components/                           # ExerciseForm, ExerciseCard, ExerciseTable,
                                            #   HistoryChart (SVG time-series), HistoryTable
    ai/
      components/ChatGPTPlanPanel.tsx       # Settings > AI Provider when 'ChatGPT plan' is picked: Continue with
                                            #   ChatGPT, model select, Manage usage, Disconnect, the one-time welcome
                                            #   modal, and useConnectReturn (on ?chatgpt=finish, POSTs /complete
                                            #   once and holds the outcome until dismissed)
    analytics/
      components/                           # RecentPRsList, StalledList, WeeklyTrendList, CalendarHeatmap
    mealPlans/
      MealPlansSection.tsx                  # List/create/delete meal plans (composed in routes/plans._index.tsx)
      components/                           # InventorySidebar, InventoryCard, AddToInventoryModal,
                                            #   WeekGrid, DayColumn, MealSlot, MealCard, MealPopover,
                                            #   SlotPickerPopover, DayTotals, WeeklyAverages
      utils/slotAmount.ts                   # How a slot's amount reads back: formatSlotAmount ("2 small",
                                            #   else grams) + slotAmountStep (one unit, or 10 for g/ml —
                                            #   derived from what one unit weighs, not a list of names)
      utils/planWeek.ts                     # isPlanForWeek — a plan's weekday slots belong to the week its `weekStart`
                                            #   declares. Dashboard "Today's Meals" and the /plans calendar both filter
                                            #   on it; without it every other week's plan stacks onto the same weekday.
                                            #   Templates (weekStart null) never match.
    nutrition/                              # Daily macro targets (settings form + the readouts every
                                            #   meal surface prices its totals against)
      components/MacroTargetsForm.tsx       # Settings card: goal (cut/maintain/bulk/custom) + activity setting;
                                            #   derived goals show read-only numbers, Custom unlocks the inputs.
                                            #   Activity 'Auto' reads the logged sessions/wk and shows which bracket
                                            #   it lands in; TDEE + macros preview the PENDING selection, not the saved one
      components/KcalReadout.tsx            # `1850/2400` — status-colored actual, faint target
      components/MacroDelta.tsx             # `P180 -12` — macro value + signed distance from its target
      components/MacroTargetBars.tsx        # Four hairline P/C/F/Fi progress bars (floors, so no overshoot state)
      utils/targets.ts                      # targetStatus/targetDelta + MACRO_TARGET_KIND — kcal is a `budget`
                                            #   (±5% band → under/on/over), every macro is a `floor` (cleared reads
                                            #   `on` at any surplus, and targetDelta prints nothing). See Macro targets
    plans/                                  # Cross-domain (meals + workouts) surfaces for /plans
      WeekCalendarSection.tsx               # Mon–Sun view of the current week (top of /plans), fed by dashboard.summary,
                                            #   and the surface you LOG onto: each day has a + that opens
                                            #   AddToInventoryModal via mealPlan.logMeal. Meals come only from plans whose
                                            #   weekStart is this week (no picker — a W7 plan must not surface in W39).
                                            #   First log of a week calls ensureWeek to bootstrap the plan.
      components/WeekCalendarDay.tsx        # One day cell: session chips, projected-workout ghost chip, meals +
                                            #   totals priced against the day's macro targets
      components/WeekMacroAverage.tsx       # Header readout: per-day average (filled days only) vs targets
      utils/weekCalendar.ts                 # Pure: buildWeekDays folds undated meal-plan slots (dayOfWeek) and dated
                                            #   sessions (startedAt) onto one week grid; projectUpcomingWorkouts
                                            #   spreads the rest of the rotation over the week's open days, spaced by
                                            #   recovery debt: planned days priced from the template
                                            #   (computeProgramRest), trained days from their logged working sets
                                            #   (recoveryHoursFromPriorSession). One pass, no repeats.
    workouts/
      WorkoutTemplatePage.tsx               # Create/edit workout template (exercises, targets, supersets). Shared by
                                            #   /workouts/new and /workouts/:workoutId.
      WorkoutSessionPage.tsx                # Active session: checklist model with pre-filled planned sets. Shared by
                                            #   /workouts/:workoutId/session and /workouts/sessions/:sessionId.
      WorkoutMode.tsx                       # WorkoutModes: setMode ButtonGroup (working/warmup/backoff/full)
      store/useWorkoutSessionStore.ts       # Zustand: global session state (sessionId, cursor, draft, rest, setTimer) — canonical "is session in progress" signal; persists across routes
                                            #   AND reloads/PWA cold starts (localStorage via zustand persist; timers are absolute timestamps, stale ones dropped on rehydrate).
                                            #   SW notification clicks route client-side via postMessage or a parked route (public/sw-custom.js → usePushRouting) — never client.navigate(), which reloads and wipes state.
                                            #   Holds NO set queue: timer mode derives it live via flattenSets(exerciseGroups) and resolves cursor
                                            #   (stable {exerciseId, setNumber} identity) against it via src/lib/workouts/timerQueue.ts
      hooks/useRestAlerts.ts                 # Root-mounted delivery controller: online rests schedule server push;
                                            #   offline or pre-acceptance failures use the page-local timeout
      components/
        BodyMap.tsx                          # Interactive front/back muscle group SVG (male/female)
        MuscleContributionList.tsx          # Tooltip lines under a body-map set count: exercise name + its sets
        MuscleHeatGrid.tsx                  # Muscle group volume/frequency stats grid
        WorkoutCard.tsx                     # Workout template card with exercise count + last session
        SessionCard.tsx                     # Session history card (date, exercises, volume)
        TemplateExerciseRow.tsx             # Exercise row in template editor (targets, mode, superset links)
        ExerciseSetForm.tsx                 # Per-exercise set form in session (planned + actual sets)
        SetRow.tsx                          # Single set row: weight, reps, RPE, type badge, confirm
        SupersetForm.tsx                    # Interleaved superset card (rounds with transition timers)
        ExerciseSearch.tsx                  # Exercise typeahead (system + custom, shows type + muscles)
        SessionReview.tsx                   # Post-workout divergence review (update template targets)
        SessionSummary.tsx                  # Completed session summary (1RM stats, volume, plan comparison)
        TimerModeView.tsx                   # Presentational timer overlay (consumed by routes/workouts.sessions.$sessionId.timer.tsx and landing AutoSection)
        SessionNotesModal.tsx               # In-session notepad: one section per template exercise (edits workoutExercises.note
                                            #   via updateExerciseNote) + a "Session notes" section (workoutSessions.notes). Debounced
                                            #   per-field autosave; opening from timer mode focuses the active exercise's section.
        TimerRing.tsx                       # SVG circular timer progress ring
        RestTimer.tsx                       # Nav timer widget (countdown / elapsed / session link)
        ImportDialog.tsx                    # Import workouts from spreadsheet/CSV
        ProfileForm.tsx                     # Body profile inputs (height/weight/age/sex) — also the TDEE inputs
        ProgramCard.tsx                     # Program row: star toggle for active + N sets/cycle stat
        ProgramsSection.tsx                 # Programs list + "New program" CTA, embedded into /plans
        ProgramEditor.tsx                   # Shared by /plans/programs/new and /plans/programs/:id (drag-reorder workouts + sidebar)
        ProgramWorkoutEditor.tsx            # Inline panel under a program row: workout name + which exercises and in
                                            #   what order. Adds via ExerciseSearch, whose empty-query suggestions rank
                                            #   by cycleOverlapLoad (this workout + both cycle neighbours). Saves with
                                            #   updateWorkout sending only id+exerciseId per row, so targets/modes/
                                            #   supersets set on /workouts/:id survive
        ProgramCyclePreview.tsx             # Numbered cycle: "1. Push → 2. Pull → wraps to 1"
        ProgramMuscleSidebar.tsx            # Stats + BodyMap + balance bars; exports BelowMevWarning
        LastSessionHint.tsx                 # Inline "last time: 80kg × 8" hint above set rows
        ExerciseGuideContent.tsx            # Renders technique guide (description + cues + pitfalls)
        EquipmentChecklist.tsx              # Toggle-chip checklist over the fixed EQUIPMENT vocabulary
        EquipmentWarning.tsx                # Amber "missing: X" chip (template rows, search results, replace modal)
        LocationsSection.tsx                # Settings card: locations CRUD + per-location equipment checklist
        RestAlertsSection.tsx               # Settings switch + test action for persistent Web Push subscription
      utils/
        sets.ts                             # generateWarmupSets, generateBackoffSets, calculateRest, shouldSkipWarmup
        export.ts                           # Workout data export
packages/db/                                # Shared package @macromaxxing/db
  schema.ts                                 # All tables (see DB Schema below)
  relations.ts                              # Drizzle relations
  types.ts                                  # Inferred types (Recipe, Ingredient, Exercise, Workout, etc.)
  custom-types.ts                           # typeidCol, newId, AiProvider, FatigueTier, MuscleGroup, SetMode, etc.
  preparation.ts                            # Preparation descriptor extraction (extractPreparation)
  formulas.ts                               # Pure workout math (estimated1RM, totalVolume, isHardSet, summarizeSessionLogs,
                                            #   isE1rmPR, isStalledExercise, roundWeight)
                                            #   shared between src/ and workers/ (workers/ can't import from src/)
  sets.ts                                   # Set-scheme math: generateBackoffSets + splitTargetSets (how targetSets
                                            #   splits into working sets + the folded backoff) — one source of truth for
                                            #   the session planner and the muscle-load aggregates
  macros.ts                                 # Pure recipe macro math: calculateRecipeTotals, calculatePortionMacros,
                                            #   toIngredientWithAmount, day/week rollups. Shared so recipe.search
                                            #   prices a portion server-side; src/features/recipes/utils/macros re-exports
  nutrition.ts                              # Pure nutrition math: Mifflin-St Jeor BMR/TDEE, deriveMacroTargets,
                                            #   and resolveMacroTargets — the ONE place a userSettings row turns
                                            #   into MacroTargets (server + client both call it). resolveActivityLevel
                                            #   turns the stored ActivitySetting into a real bracket: 'auto' maps
                                            #   trainingSessionsPerWeek through activityFromTrainingFrequency.
                                            #   carbFloorPerKg maps trainingHardSetsPerWeek → g/kg. See Macro targets
  units.ts                                  # Ingredient measurement units: VOLUME_UNITS, isVolumeUnit, getAllUnits
                                            #   (stored rows + the volume units density implies) and resolveUnitGrams —
                                            #   the ONE place an {amount, unit} pair becomes grams (server + client).
                                            #   A unit's grams is EDIBLE weight on the same basis as the per-100g macros
  muscle-load.ts                            # Pure muscle-load aggregation (MEV/MAV/MRV zones, balance ratios) +
                                            #   plannedRowContributions (template row → per-muscle contributions) +
                                            #   computeExerciseBreakdown (contributions → which exercises put the sets
                                            #   on each muscle; merges by name, sums to that muscle's workingSets)
  equipment.ts                              # EQUIPMENT_CATEGORIES + missingEquipment/equipmentSet/formatEquipment (labels = startCase of value)
  weights.ts                                # The ONE place a computed load (warmup %, backoff %, estimate) becomes a
                                            #   weight someone can lift: LOAD_CLASSES/loadClass (which equipment carries
                                            #   the weight) + weightSnapper/snapperFor. See Loadable weights below.
                                            #   Also implementCount: how many bells the load sits on — VOLUME ONLY
workers/functions/
  [[catchall]].ts                            # Root catchall: turns CF Pages SPA-fallback HTML into 404 for asset-shaped paths
  api/[[route]].ts                          # Hono entry: Clerk auth middleware → image upload/delete routes → tRPC handler
  lib/
    trpc.ts                                 # TRPCContext { db, user, env }, publicProcedure, protectedProcedure
    router.ts                               # Merges all route files into appRouter
    auth.ts                                 # Clerk cookie verification → AuthUser { id, email }
    db.ts                                   # Drizzle D1 setup → Database type
    inventory.ts                            # toInventoryItem: the ONE place a meal-plan inventory row's
                                            #   recipe-or-ingredient union is resolved (+ INGREDIENT_PORTION_GRAMS)
    ai-utils.ts                             # Multi-provider AI client (Gemini/OpenAI/Anthropic), model fallback.
                                            #   AiCredentials = an API key OR a ChatGPT plan session
    chatgpt.ts                              # Sign in with ChatGPT, plan usage: OAuth connect/callback, token
                                            #   refresh under a D1 lease, revoke, model catalog, and the fetch
                                            #   adapter that streams plan inference for the AI SDK. See ChatGPT plan
    oidc.ts                                 # PKCE + RS256 ID-token verification (no library)
    crypto.ts                               # AES-GCM encrypt/decrypt for API keys
    constants.ts                            # Shared constants + Zod schemas
    utils.ts                                # Shared backend helpers (toStartCase, etc.)
    routes/
      dashboard.ts                          # dashboard.* endpoints
      recipes.ts                            # recipe.* endpoints
      ingredients.ts                        # ingredient.* endpoints
      mealPlans.ts                          # mealPlan.* endpoints
      workouts.ts                           # workout.* endpoints
      analytics.ts                          # analytics.* endpoints (PRs, stalled, top, weeklyTrend, calendarHeatmap)
      ai.ts                                 # ai.* endpoints
      settings.ts                           # settings.* endpoints
      restNotifications.ts                  # restNotifications.* subscription/schedule/cancel/test endpoints
      user.ts                               # user.* endpoints
workers/rest-notifications/                 # Dedicated Cloudflare Queue consumer for delayed Web Push
  index.ts                                  # Queue adapter, D1 repository, and acknowledgement boundary
  process.ts                                # Atomic claim + send/expire/fail state machine
  wrangler.toml                             # Consumer binding (Pages remains producer-only)
scripts/
  flatten-migrations.ts                     # Copy Drizzle's nested migration SQL to Wrangler's flat layout
  seed-exercises.ts                         # System exercises with muscle group mappings + strength standards
  seed-usda.ts                              # Import USDA Foundation + SR Legacy foods into D1
  build-widgets.ts                          # Bundle src/mcp-widgets/ → workers/functions/widgets/widgets.generated.ts (WIDGET_HTML) for MCP Apps
  verify-widget.ts                          # Headless render check for the MCP Apps widget (Vite fixture → inlined HTML → screenshot)
src/mcp-widgets/                            # MCP Apps widget: shell (widget.tsx boots ext-apps App) + presentational views
                                            #   (MuscleLoadWidgetView) that mount app components (MuscleLoadPanel/BodyMap). See MCP Server below.
```

## Routes

```
/                                    → DashboardPage (signed-in) / LandingPage (signed-out)
/recipes                             → RecipeListPage
/recipes/new                         → RecipeEditorPage
/recipes/:id                         → RecipeEditorPage
/recipes/:id/cook                    → CookModePage
/ingredients                         → IngredientListPage
/exercises                           → ExerciseListPage
/exercises/new                       → ExerciseDetailPage (create mode)
/exercises/:id                       → ExerciseDetailPage (editor + history chart/table)
/plans                               → PlansPage (This week calendar + Meal Plans + Workout Programs sections)
/plans/programs/new                  → ProgramEditor (new program)
/plans/programs/:id                  → ProgramEditor (edit program)
/plans/:id                           → MealPlannerPage
/workouts                            → WorkoutListPage
/workouts/new                        → WorkoutTemplatePage
/workouts/:workoutId                 → WorkoutTemplatePage
/workouts/:workoutId/session         → WorkoutSessionPage (new session from template)
/workouts/sessions/:sessionId        → WorkoutSessionPage (existing session)
/workouts/sessions/:sessionId/timer  → TimerMode (nested child route)
/analytics                           → AnalyticsPage (PRs, stalled lifts, weekly trend, calendar heatmap)
/settings                            → SettingsPage
/privacy, /terms, /support           → Static docs pages (DocPage). Their URLs go into the ChatGPT plugin and Claude
                                       connector directory listings, so keep the paths stable
```

## DB Schema

```
users(id PK clerk_user_id, email,
      lastPushSubscriptionAt?, lastRestAlertTestAt?, lastRestAlertScheduledAt?, lastRestAlertCancelledAt?)
  → userSettings(userId FK, aiProvider, aiApiKey encrypted, aiModel, batchLookups, modelFallback,
                 heightCm?, weightKg?, age?, sex: male|female,
                 activityLevel?: auto|sedentary|light|moderate|active|very_active,  -- 'auto' = derived from
                                 -- logged session frequency on read; plain text column, widening needs no migration
                 nutritionGoal?: cut|maintain|bulk|custom,
                 targetKcal?/targetProtein?/targetCarbs?/targetFat?/targetFiber?  -- ONLY read when goal='custom')
  → pushSubscriptions(id typeid:psb, userId FK, endpoint unique, p256dh, auth, createdAt, updatedAt)

ingredients(id typeid:ing, userId, name, protein/carbs/fat/kcal/fiber per 100g raw, density?, sourceId?,
            source: manual|ai|usda|openfoodfacts|label, sourceUrl? -- product page a label was read off)
  → ingredientUnits(id typeid:inu, ingredientId, name e.g. tbsp/scoop/pcs, grams, isDefault, source)
    -- `grams` is EDIBLE weight, on the same basis as the parent's per-100g macros: 1 pcs avocado is
    -- the ~140g of flesh, not the ~200g fruit with skin and pit. Volume units (ml/tsp/tbsp/dl/cup)
    -- are NOT stored — they're derived from `ingredients.density` (see packages/db/units.ts)

recipes(id typeid:rcp, userId, name, instructions?, prepMinutes?, cookMinutes?,
        cookedWeight?, discardedFat? -- grams of rendered fat
        -- left in the pan; calculateRecipeMacros subtracts it (fat + 9 kcal/g) from every consumed-macro
        -- surface, portionSize?, isPublic, sourceUrl?, image?)
  -- No `type` column: every row is a recipe someone authored. Bare ingredients and packaged products
  -- used to be stored here as wrapper recipes; both are ingredients now (see Meal Plans)
  → recipeSections(id typeid:rcs, recipeId, name, instructions?, sortOrder)
  → recipeIngredients(id typeid:rci, recipeId, sectionId?, ingredientId?, subrecipeId?, amountGrams, displayUnit?, displayAmount?, preparation?, sortOrder)

mealPlans(id typeid:mpl, userId, name? -- null reads as its week number, weekStart?: 'YYYY-MM-DD' Monday -- null = reusable template)
  → mealPlanInventory(id typeid:mpi, mealPlanId, recipeId?, ingredientId?, totalPortions)
    -- CHECK: exactly one of recipeId/ingredientId. An ingredient row counts in 100 g portions
    → mealPlanSlots(id typeid:mps, inventoryId, dayOfWeek 0=Mon..6=Sun, slotIndex, portions default 1,
                    displayAmount?, displayUnit?  -- the amount as typed ("2 small"); null on recipe slots)

locations(id typeid:loc, userId, name, UNIQUE(userId, name))
  → locationEquipment(id typeid:leq, locationId ON DELETE CASCADE, equipment, UNIQUE(locationId, equipment))

exercises(id typeid:exc, userId?, name, type: compound|isolation, fatigueTier: 1-4, bwMultiplier default 0 — 0=absolute load, >0=bodyweight fraction)
  → exerciseMuscles(id typeid:exm, exerciseId, muscleGroup, intensity 0.0-1.0)
  → exerciseEquipment(id typeid:exq, exerciseId ON DELETE CASCADE, equipment, UNIQUE(exerciseId, equipment))
  → exerciseGuides(id typeid:egd, exerciseId unique, description, cues JSON string[], pitfalls JSON string[]?, updatedAt)

strengthStandards(id typeid:ssr, compoundId FK, isolationId FK, maxRatio)

workouts(id typeid:wkt, userId, name, trainingGoal: hypertrophy|strength, locationId? — ON DELETE SET NULL, sortOrder)
  → workoutExercises(id typeid:wke, workoutId, exerciseId, sortOrder, targetSets?, targetReps?, targetWeight?,
                     setMode: working|warmup|backoff|full, supersetGroup?, note? — shown in timer mode)

workoutSessions(id typeid:wks, userId, workoutId?, locationId? — snapshotted from template, ON DELETE SET NULL, name?, startedAt, completedAt?, notes?)
  → sessionPlannedExercises(id typeid:spe, sessionId, exerciseId, sortOrder, targetSets?, targetReps?,
                            targetWeight?, setMode, trainingGoal?, supersetGroup?)
  → workoutLogs(id typeid:wkl, sessionId, exerciseId, setNumber, setType: warmup|working|backoff,
                weightKg, reps, rpe?, failureFlag)
  → restNotificationJobs(id typeid:rnj, sessionId ON DELETE CASCADE, userId, subscriptionId ON DELETE CASCADE,
                         dueAt, expiresAt, status: scheduled|sending|sent|cancelled|expired|failed, queuedAt?)

workoutPrograms(id typeid:wpr, userId, name, sortOrder, UNIQUE(userId, name))
  → workoutProgramItems(id typeid:wpi, programId, workoutId, sortOrder)  -- both FKs ON DELETE CASCADE
userSettings += activeProgramId? typeid:wpr  -- nullable, ON DELETE SET NULL

workoutSkips(id typeid:wsk, userId, workoutId ON DELETE CASCADE, skippedAt)  -- "didn't do this one"

usda_foods(fdc_id PK integer, description, data_type: foundation|sr_legacy, protein/carbs/fat/kcal/fiber per 100g, density?)
  → usda_portions(id autoincrement PK, fdc_id FK, name, grams, is_volume)

apiTokens(id typeid:atok, userId FK, name, tokenHash unique, lastUsedAt?, createdAt)

chatgptConnections(userId PK FK, subject -- ID token sub, email? -- only if verified, tokens + tokensIv -- AES-GCM
                   JSON {accessToken, refreshToken}, accessTokenExpiresAt, model -- slug from the account's catalog,
                   refreshLockedUntil? -- refresh lease, createdAt, updatedAt)
```

All IDs use TypeID prefixes (e.g. `ing_abc123`). All timestamps are unix epoch integers.
Muscle groups (fixed set): chest, upper_back, lats, front_delts, side_delts, rear_delts, biceps, triceps, forearms, quads, hamstrings, glutes, calves, core.
Equipment (fixed set, shared by exercises + locations — see `EQUIPMENT` in packages/db/custom-types.ts): free weights (barbell, ez_bar, trap_bar, dumbbell, kettlebell), racks/benches (squat_rack, bench_flat, bench_adjustable, preacher_bench, smith_machine), cables (cable_station, lat_pulldown), machines (pec_deck, chest_press_machine, shoulder_press_machine, chest_supported_row, leg_press, hack_squat, leg_curl_machine, leg_extension_machine, calf_machine, hip_thrust_machine, back_extension), rig/bodyweight (pullup_bar, dip_station, suspension_trainer, resistance_band), conditioning (sled, battle_ropes, boxing_bag), cardio (rowing_machine, ski_erg, air_bike, spin_bike, treadmill, stair_climber).

## Design Tokens

Use these Tailwind classes (defined in `src/index.css`):

**Surfaces:** `bg-surface-0` (base), `bg-surface-1` (cards), `bg-surface-2` (hover)
**Text:** `text-ink`, `text-ink-muted`, `text-ink-faint`
**Border:** `border-edge`
**Macro colors:** `text-macro-protein`, `text-macro-carbs`, `text-macro-fat`, `text-macro-kcal`, `text-macro-fiber`
**Accent:** `bg-accent`, `text-accent`, `hover:bg-accent-hover`
**Radius:** `rounded-sm` (4px), `rounded-md` (6px)
**Sizing:** Use `size-4` instead of `w-4 h-4`
**Shell width:** `max-w-8xl` (1440px) on the nav + `<main>` — a custom `--container-8xl`, since Tailwind stops at 7xl (1280px)
**Breakpoints:** added `2xs` (375px) and `xs` (480px); **`2xl` is retuned from 1536px to 1440px** so it fires exactly
where the shell hits `max-w-8xl` and stops growing. `2xl:` therefore means "the shell is at full width, spend the
slack" — the recipe ingredient table's Fiber column is the first user. Change one of the two 90rem values and the
pairing breaks.

No shadows — borders-only depth strategy.

## Patterns

- All numbers use `font-mono tabular-nums`
- Macro visualization: `MacroRing` (donut), `MacroBar` (stacked bar), `MacroReadout` (single value) — accept `macros` object prop, not individual scalars
- Macro numbers render through `formatMacro` (`features/recipes/utils/format`): whole calories, 0.1 g for
  everything else. Stored values are longer — USDA carries 2 decimals, and a per-100 g value someone divided
  out carries all 13 (`68.8372093023256`) — so a cell printing `{ingredient.kcal}` raw prints every digit
- Reuse existing types (`Pick<AbsoluteMacros, ...>`, `RouterOutput`, etc.) — never manually spell out fields that an existing type already covers
- Never cast types. There's a 99% chance you're wrong or dug yourself into a corner, and you will introduce bugs. Always prefer `const foo: Type = bar` over `const foo = bar as Type`
- Always prefer using TypeID types, like `Exercise['id]` instead of strings.
- Shared types live in `@macromaxxing/db` (packages/db/types.ts), re-exported via `~/lib/` for frontend (e.g. `~/lib/macros`)
- Forms use `Input` from `~/components/ui/Input`
- List-page search boxes use `SearchInput` from `~/components/ui`; the page reads the term from `?search=`. Never bind an
  input's `value` to a search param: a navigation commits after the route's `clientLoader`, and React drops every key
  typed before that
- Buttons use `Button` with variants: `default`, `destructive`, `outline`, `ghost`. `Button` defaults to `type="button"` — pass `type="submit"` explicitly for form submit buttons (silent failure otherwise).
- Connected toggle groups use `ButtonGroup` from `~/components/ui` — supports `size` (`sm`/`md`), `expandedLabel` for hover-to-expand, and read-only mode (omit `onChange`). Do NOT use inline button groups.
- Cards use `Card`, `CardHeader`, `CardContent` from `~/components/ui/Card`
- tRPC client: `import { trpc } from '~/lib/trpc'`
- Global UI chrome (Nav, banners, overlays) that reacts to workout state must source from `useWorkoutSessionStore`, not `useMatch`/route. Route gating misses routes you navigate away to mid-session. Pick the signal carefully: `sessionId !== null` = session exists (even before user starts), `sessionStartedAt !== null` = timer activated (user has started at least one set), `rest !== null` = rest countdown running. Example: `const timerActive = useWorkoutSessionStore(s => s.sessionStartedAt !== null)`.
- **PR detection:** `e1RM > priorMax + 0.5kg` tolerance via `isE1rmPR` from `@macromaxxing/db`. Render PRs as `text-success` + `↑` glyph — no chrome, no toast, no celebration animation (locked design decision).
- **Hand-rolled SVG charts:** no charting library in v1. Use `<svg viewBox>` + responsive sizing; share scale math via `src/lib/chart/scale.ts` (linear/log scales, ticks, padding). Defer Recharts/Visx until brushing/zoom/multi-series demand it.
- React components should have this style, using implicit return if possible:
	```tsx
	export interface CookedWeightInputProps {
		cookedWeight: number | null
		rawTotal: number
		onChange: (value: number | null) => void
	}

	export const CookedWeightInput: FC<CookedWeightInputProps> = ({ cookedWeight, rawTotal, onChange }) => <div>...
	```

## API Structure

```
trpc.recipe.get/create/update/delete
trpc.recipe.list                            # Library page feed (infinite query): same lean rows as search, plus
                                            #   filters search/mine/sort and cursor paging ({ items, nextCursor,
                                            #   mineCount }). recent/name sort in SQL and load one page; a macro
                                            #   sort prices EVERY match, sorts, then slices, because a per-page
                                            #   sort would rank only the rows that happened to load.
trpc.recipe.search                          # Lean picker feed: SQL name match, per-portion macros computed
                                            #   server-side, NO nested ingredients. Filters: search, limit/offset.
                                            #   Use for "find a recipe to log/plan".
trpc.recipe.addSection/updateSection/removeSection
trpc.recipe.addIngredient/updateIngredient/removeIngredient
trpc.recipe.addSubrecipe                    # Add recipe as subrecipe component (with cycle detection)
trpc.ingredient.list/create/update/delete/findOrCreate/batchFindOrCreate
trpc.ingredient.addFromLabel                # Packaged product from its label: PER-SERVING macros in, per-100g
                                            #   plus a serving-sized 'pcs' unit out. No recipe involved.
trpc.ingredient.listUnits/createUnit/updateUnit/deleteUnit
trpc.mealPlan.list/get/create/update/delete/duplicate   # create/update/duplicate take weekStart (null = template)
                                            #   and an optional name (null = unnamed; update null clears it)
trpc.mealPlan.ensureWeek                    # Idempotent find-or-create of a week's plan — call before logging with no planId
trpc.mealPlan.logMeal                       # LOGGING verb: recipe or bare ingredient → inventory + slot in one call.
                                            #   Ingredient entries take `grams`, or `amount` + `unit` (e.g. 0.5 pcs)
                                            #   resolved server-side against that ingredient's units — unknown unit errors
trpc.mealPlan.addToInventory/updateInventory/removeFromInventory
trpc.mealPlan.allocate/updateSlot/removeSlot/copySlot   # allocate = PLANNING verb (never grows the pool).
                                            #   updateSlot corrects an amount: an ingredient slot takes
                                            #   `displayAmount` in its own unit, a recipe slot takes `portions`
trpc.workout.guide                                                        # No-arg orientation doc (MCP tool workout_guide) — training/program-design conventions reference incl. bwMultiplier bodyweight logging
trpc.workout.listExercises/createExercise/updateExercise/deleteExercise   # System + user exercises with muscle mappings + equipment; listExercises filters: type?, search?, muscleGroup?, equipment[]? (AND), limit?/offset?
trpc.workout.getGuide/upsertGuide/deleteGuide                             # Technique guide (description, cues, pitfalls) per exercise; system guides read-only
trpc.workout.listLocations/createLocation/updateLocation/deleteLocation   # Training locations with equipment checklists (replace-all array on update)
trpc.workout.listWorkouts/getWorkout/createWorkout/updateWorkout/reorderWorkouts/deleteWorkout   # Templates carry optional locationId; updateWorkout.exercises merges by wke_ id (undefined=leave, null=clear; no id=insert; orphans deleted); get/list accept verbose:false to omit nested muscle/equipment lists; listWorkouts also: search?, trainingGoal?, locationId?
trpc.workout.listPrograms/getProgram/createProgram/updateProgram/deleteProgram/reorderPrograms
trpc.workout.setActiveProgram               # Set/clear active program (drives Dashboard "Up next" cycle)
trpc.workout.skipWorkout/unskipWorkout      # Record/undo "didn't do this one" — moves "Up next" past it
trpc.workout.programMuscleLoad              # Per-muscle aggregate across the program cycle (zones, balances, below-MEV)
trpc.workout.listSessions/getSession/createSession/completeSession/updateSessionNotes/deleteSession  # get/list accept verbose:false (omit nested muscle/equipment; on listSessions also drops logs[] in favour of its summary rollup); listSessions also: window?, completed?, workoutId?, exerciseId?, limit
trpc.workout.updateExerciseNote             # Set a template exercise's per-exercise note (workoutExercises.note, shown in timer mode)
trpc.workout.updateTemplateExercise         # Patch a single template row by wke_ (targets/mode/note/etc.; undefined=leave, null=clear)
trpc.workout.replaceTemplateExercise        # Swap exercise on a template row by wke_ (preserves note/mode/superset; resets sets/reps)
trpc.workout.updatePlannedExercise          # Session-scoped plan edit (setMode, trainingGoal, targets) — does not touch the template
trpc.workout.updateSessionLocation          # Session-scoped location change (traveling) — does not touch the template's locationId
trpc.workout.replaceSessionExercise         # Swap an exercise in an active session (moves logs + plan row, resets targets, seeds estimated weight)
trpc.workout.lastSessionForExercise         # Single-exercise last-session lookup (UI + MCP: LastSessionHint / agents)
trpc.workout.lastSessionsForExercises       # Batched variant — single query for N exercises (UI-only; avoids N+1 on session entry)
trpc.workout.addSet/updateSet/removeSet
trpc.workout.muscleGroupStats               # Volume per muscle group (weighted by intensity) over N days
trpc.workout.exercisesByMuscleGroup         # Exercises (system + custom) targeting a muscle group, sorted by that muscle's intensity
trpc.workout.sessionsByMuscleGroup          # Logged sessions that trained a muscle group (working sets), with contributing exercises + effective sets/volume
trpc.workout.coverageStats                  # Template muscle coverage for body map
trpc.workout.exerciseMuscleLoad             # Single-exercise muscle breakdown at a given sets/reps/weight dose
trpc.workout.workoutMuscleLoad              # Workout-template weekly breakdown with MEV/MAV/MRV zones + balance ratios
trpc.workout.sessionMuscleLoad              # Logged-session breakdown from actual hard sets + balance ratios
trpc.restNotifications.publicKey/registerSubscription/unregisterSubscription
trpc.restNotifications.scheduleRest/cancelRest/sendTestNotification
                                            # Authenticated Web Push control plane; scheduleRest accepts at most 15m,
                                            #   verifies session/subscription ownership, and enqueues one opaque job ID
trpc.workout.muscleGroupTrend               # Current vs rolling-average muscle load per window (sets + kg·reps delta %)
trpc.workout.exerciseHistory                # Per-exercise time series (top set, e1RM, volume per session) over 4w/12w/1y
trpc.workout.generateWarmup/generateBackoff # Auto-calculated warmup/backoff sets, snapped to what the exercise's
                                            #   equipment can load
trpc.workout.importWorkouts                 # Import workout templates from spreadsheet text
trpc.workout.importSets                     # Import sets from CSV/spreadsheet text
trpc.workout.listStandards                  # Compound-to-isolation strength ratio standards
trpc.dashboard.summary                      # Aggregated dashboard data: today's meals, recent sessions, workout
                                            #   templates, and macroTargets (resolved from the same settings row)
trpc.analytics.recentPRs                    # Recent personal records (e1RM PRs vs prior max) within window
trpc.analytics.stalledExercises             # Exercises with no progression over N sessions (flag for deload/swap)
trpc.analytics.topExercises                 # Top exercises by hard-set count over window
trpc.analytics.weeklyTrend                  # Per-muscle current-period vs prior-period delta (sets + tonnage)
trpc.analytics.calendarHeatmap              # Per-day training density (sessions, sets) for calendar grid
trpc.analytics.weeklyVolumeByMuscle         # Per-week intensity-weighted volume by muscle group (Monday-aligned UTC grid)
trpc.settings.get/save
trpc.settings.getProfile/saveProfile         # Body profile (height, weight, age, sex)
trpc.settings.getTargets/saveTargets         # Macro targets: getTargets accepts optional nutritionGoal (cut/maintain/bulk) to preview a derived goal; otherwise it uses the saved goal
                                             #   (plus trainingSessionsPerWeek + resolvedActivityLevel, so an 'auto'
                                             #   setting explains itself without the caller knowing the brackets)
trpc.settings.listTokens/createToken/deleteToken    # Personal access token management
trpc.settings.chatgpt                        # { available, usageUrl, connection: { email, model } | null }
trpc.settings.chatgptModels/setChatGPTModel  # The connected plan's live model catalog; pick the model AI calls run on
trpc.settings.disconnectChatGPT              # Revoke the grant at OpenAI (best effort) and delete it
trpc.ai.lookup                              # Returns { protein, carbs, fat, kcal, fiber, density, units[], source } per 100g
trpc.ai.estimateCookedWeight                # Returns { cookedWeight } based on ingredients + instructions
trpc.ai.generateInstructions                # Returns steps for the editor to save on the recipe or section
trpc.ai.parseRecipe                         # Parses a URL or pasted recipe. Includes imageUrl and explicit prep and cook times.
trpc.ai.parseProduct                        # Parses product nutrition from URL (JSON-LD Product → AI fallback)

# Non-tRPC routes (raw Hono, multipart form data)
POST   /api/recipes/:id/image              # Upload recipe image to R2 (max 5MB, image/* only)
DELETE /api/recipes/:id/image              # Remove recipe image (cleans up R2 if upload)
POST   /api/chatgpt/connect                # Start Sign in with ChatGPT: returns { url }, sets the sealed chatgpt_oauth cookie
GET    /api/chatgpt/callback               # OAuth redirect target; only records code/state/error into the cookie,
                                           #   then redirects to /settings?chatgpt=finish
POST   /api/chatgpt/complete               # Called by the signed-in app: stores the grant for that user if they
                                           #   started the connect; returns { result: ChatGPTConnectResult }

# MCP endpoint (Model Context Protocol)
POST   /api/mcp                                       # MCP server (Clerk OAuth bearer OR personal token, stateless)
GET    /.well-known/openai-apps-challenge             # ChatGPT plugin domain verification token (OPENAI_APPS_CHALLENGE, plain text)
GET    /.well-known/oauth-protected-resource/api/mcp  # RFC 9728 metadata (public, points at Clerk auth server)
GET    /.well-known/oauth-protected-resource          # Same document, for clients that probe the root
GET    /.well-known/oauth-authorization-server        # RFC 8414 metadata (proxies Clerk FAPI, scopes_supported narrowed to MCP_OAUTH_SCOPES, public)
GET    /.well-known/ai-catalog.json                   # AI Catalog (public): one entry pointing at the MCP Server Card
GET    /api/mcp/server-card                           # MCP Server Card, SEP-2127 (public): name, version, endpoint, protocol versions.
                                                      #   Its own Pages Function, so it never reaches the Hono auth path. Both
                                                      #   documents live in workers/functions/lib/mcp-server-card.ts, which also owns
                                                      #   MCP_SERVER_INFO (the serverInfo /api/mcp reports) and reads the protocol
                                                      #   versions from the SDK's SUPPORTED_PROTOCOL_VERSIONS
```

`ingredient.findOrCreate` - Checks DB for existing ingredient (case-insensitive, auto-normalizes to Start Case), then tries USDA API, falls back to AI if not found. Returns `{ ingredient, source: 'existing' | 'usda' | 'ai' }`. AI also populates units (tbsp, pcs, scoop, etc.) with gram equivalents.

`ingredient.batchFindOrCreate` - Same as `findOrCreate` but for multiple ingredients at once. DB lookup via `IN` clause, parallel USDA lookups, single AI call for all unknowns. Returns results in input order. Gated by `batchLookups` user setting.

**Per-user AI settings** (both off by default):
- `batchLookups` — batch N ingredient AI calls into 1 (fewer requests, may reduce accuracy)
- `modelFallback` — retry with cheaper models on 429 (Gemini fallback chain: gemini-2.5-flash → gemini-2.5-flash-lite-preview → gemma-3-27b-it)

**ChatGPT plan** — `aiProvider: 'chatgpt'` runs every AI call on the user's own ChatGPT plan through
[Sign in with ChatGPT](https://developers.openai.com/siwc), so they need no API key. Login stays on Clerk. This is
a connect from Settings, and the plan is the only thing it grants.
- **Hidden until OpenAI issues a client.** Plan usage for a hosted app is partner-only: the interest form, then an
  `oaiapp_` client under platform.openai.com/oauth-apps, review, Publish. `chatgptClient(env)` is null without
  `CHATGPT_CLIENT_ID`, and `settings.chatgpt.available` hides the provider. Register
  `https://<origin>/api/chatgpt/callback` exactly; the redirect URI is built from the request origin.
- **The credential is the grant, not a key.** It lives in `chatgpt_connections`, so `user_settings.ai_api_key` is
  untouched and switching back to Gemini/OpenAI/Anthropic needs no re-entry. `getAiSettings` resolves either one
  into `AiCredentials` (a key, or `{ accessToken, model }`), which is all `generateTextWithFallback` takes.
- **Two bindings: the cookie to the browser, the finish to the signed-in user.** `/connect` seals `{ userId,
  state, nonce, verifier }` into an HttpOnly `chatgpt_oauth` cookie (SameSite=Lax, 10 min). If `state` alone
  bound the round trip, someone could start a connect on their account and send the link to a victim, whose
  consent would put the victim's plan on the attacker's account. So don't move the transaction to a D1 row keyed
  by state. The callback is a cross-site navigation and can't trust the Clerk session, so it only records what
  came back. `/complete` is an app fetch with a live session, and it refuses (`wrong_account`) unless the
  signed-in user is the one who started. That covers a shared browser where someone else signed in mid-flow.
- **One refresh per grant at a time.** The access token lives an hour, the refresh token rotates, and a reused
  one can be rejected. `refreshSession` takes a lease (`refreshLockedUntil`, conditional on `updatedAt`) and other
  requests wait for the new token. Every write after that (new tokens, a dead-grant delete, the release) is
  conditional on the lease value. A reconnect clears the lease, so a late refresh of the replaced grant can't
  overwrite or delete the new one. Token calls time out at 10 s, inside the 15 s lease, so a lease never lapses
  while a rotation is in flight.
- **Strict structured outputs constrain every AI schema.** OpenAI (BYOK) and the plan send `strict: true` JSON
  schemas. The root must be an object, so a list goes through `Output.array({ element })` (the batch lookup), never
  `Output.object` over `z.array`. `format: uri` is not supported, so URLs are plain strings validated after parsing
  (`imageUrl`). Fields are `.nullable()`, never `.optional()`.
- **Plan inference must stream.** It takes only `stream: true, store: false`, and it reports a spent allowance as
  a `response.failed` event inside a 200 stream. `planFetch` sends the request streamed and hands the AI SDK the
  terminal event as a normal JSON body, so `generateText` + `Output.object` work unchanged. `chatgptPlanError`
  turns a spent allowance (`..._usage_limit_exceeded`, 429) into a message that links chatgpt.com/settings/usage,
  and the temporary `..._usage_unavailable` (503) into a retry-later message that keeps the grant.
- **The model comes from the account's own catalog** (`GET /v1/models`, `visibility: list`). The first entry is
  picked at connect and can be changed in Settings. The plan has no fallback chain.

**Macro targets** — one budget and four floors, which deliberately do NOT sum:
- **`kcal` is a budget; protein/carbs/fat/fiber are floors.** Calories are the only number where
  overshooting means anything. Clearing a macro floor is the whole ask, so the calories left once
  every floor is paid for belong to no macro. `MACRO_TARGET_KIND` (features/nutrition/utils/targets)
  carries the distinction; `targetStatus` never returns `over` for a floor and `targetDelta` prints
  nothing once one is cleared. **`protein*4 + carbs*4 + fat*9 < kcal` is correct, not a rounding bug** —
  do not "fix" `deriveMacroTargets` to make them add up.
- Carbs used to BE the leftover (`kcal - protein - 25% fat`), which produced a 363 g "target" for a
  104 kg user and turned every fat-heavy day into a false miss. Fat was a share of calories, so a cut
  moved it for no physiological reason. Both are now per-kg floors.
- **The carb floor scales on HARD SETS, not sessions.** `trainingHardSetsPerWeek` is a separate query
  from `trainingSessionsPerWeek` over the same 28d window (both in workers/lib/training-frequency.ts).
  Sessions drive the TDEE bracket; hard sets drive glycogen, and a 5-set arm day and a 15-set leg day
  are one session each. Never reuse one for the other.
- Floors can outrun the budget on an aggressive cut at high volume. The priority order is protein ->
  essential fat -> carbs, squeezed down to `CARB_RDA_GRAMS` (130 g) and no further. `kcal` is never
  adjusted to accommodate a floor, and a budget too small even for the RDA leaves the floors visibly
  summing past it, which is the honest reading of that deficit.
- A `null` hard-set count falls to the LOWEST bracket, unlike `auto` activity which stays neutral: a
  carb floor guessed high prescribes carbs the user has no training reason to eat.

**Meal Plans** - A Mon–Sun grid of meals, used both as a plan and as a log:
- **Log vs plan is tense, not a mode.** The same rows serve both: a plan whose `weekStart` is ahead is
  intent, one behind is a record. There is deliberately no `isLog` flag — nothing about a slot changes
  when Thursday stops being upcoming.
- `mealPlans.weekStart` is the Monday (`YYYY-MM-DD`) the plan's weekday slots fall on; **null = reusable
  template**. Stored as a date key, not an epoch, because `getWeekStart` resolves in the user's local
  time and an epoch would bake the client's timezone into a column the server/MCP read back blind.
- **`mealPlans.name` is nullable and usually null.** Most plans are just "the week", so nothing is stored
  and the label is derived: `mealPlanLabel` (`src/lib/mealPlans.ts`) → the name, else `Week <ISO week>`,
  else `Untitled template`. Never render `plan.name` directly — an unnamed plan would come out blank. The
  derivation is client-side on purpose: the ISO week has to be computed in the user's locale, the same
  reason `weekStart` is a date key. Clearing the rename field writes null rather than being ignored,
  which is the only way back to the derived label.
- **Two write verbs, and the difference is load-bearing.** `addToInventory` + `allocate` is the PLANNING
  path: it declares a portion pool up front ("I cooked 6 portions") and `allocate` never grows it, so
  spreading a cook-up too thin still warns. `logMeal` is the LOGGING path: one call, find-or-create the
  inventory row, and the pool grows to cover what was allocated so the warning stays quiet on a diary.
- **A logged ingredient amount is `{ amount, unit }`, and the server does the multiplication.** Grams
  stay the storage unit, but a client that pre-multiplies is a second conversion rule waiting to drift
  from `resolveUnitGrams` — so the modal and MCP agents both send `0.5 pcs` and let `logMeal` price it
  from the ingredient's own table (`grams` still accepted for callers that measured on a scale). An
  unknown unit is an error, never a silent 1 g fallback. This is only as accurate as the unit rows
  themselves: `ingredientUnits.grams` must be EDIBLE weight (see DB Schema), which is what the AI
  lookup prompts now demand — a whole-fruit gram value overstates every logged piece by the peel.
- **A slot stores what was typed next to what it resolved to, and the server moves both together.**
  A wrapper holds 100 g, so two small eggs land in `portions` as `0.76` — a true number that reads
  as nothing. `displayAmount`/`displayUnit` carry the `2 small`, so the card renders it and steps by
  whole eggs. `portions` stays the only number macros multiply by. `updateSlot` takes ONE side and
  recomputes the other through `resolveUnitGrams`; never write them independently, or a card claims
  `2 small` over macros priced for three. A swap onto another inventory row clears the pair, since
  the amount was counted in the old ingredient's unit. Rows logged by `grams` (and everything
  predating the columns) carry no unit and read back in grams, which is what was measured anyway.
- **An inventory row points at a recipe OR a bare ingredient, and the union is resolved in exactly one
  place.** `toInventoryItem` (`workers/functions/lib/inventory.ts`) hands back an ingredient dressed as
  a 100 g single-ingredient recipe, so macros, the grocery list, the week calendar, and the export all
  keep reading one shape and none of them branch. The projection carries `id: null`; the row's own
  `recipeId`/`ingredientId` is the discriminator, and a `CHECK` enforces exactly one.
  - This used to be a real `type: 'ingredient'` row in `recipes`, find-or-created per ingredient. It cost
    a hidden duplicate of every logged ingredient, a table full of rows no list surface would show, and
    a `type` column read as a visibility flag. Do not reintroduce it: if a bare ingredient needs to look
    like a recipe, project it, don't store it.
  - Surfaces that show a portion COUNT must still special-case ingredient rows (`inv.ingredientId !==
    null` → render the amount, see `formatSlotAmount`); `×2.5` is a meaningless way to say 250 g.
- Bare-ingredient rows are filtered out of `AddToInventoryModal`'s inventory quick-picks. They duplicate
  the Ingredients row, and the quick-pick goes through `allocate` — which doesn't grow the pool, so
  re-logging one would trip the very over-allocation warning logging is meant to stay clear of.
- Slots reference inventory items, enabling portion tracking (remaining = total - allocated)
- Over-allocation allowed with visual warning
- `slotIndex` is a **position within a day, not an identity**. Clients send the index of the slot they saw as
  empty, which goes stale the moment another allocation lands there, so `allocate`/`copySlot` resolve a taken
  index server-side by appending after the day's last one. `DayColumn` buckets slots by index (rather than
  writing into a sparse array) so a duplicate can never hide a meal, and day totals sum the slots themselves —
  when they disagreed, the column footer showed less than the inventory and weekly averages counted.
- A plan's slots belong to the week it declares via `weekStart` — see `isPlanForWeek` (features/mealPlans/utils).
  Templates (null) never match, so they stay off every "what am I eating now" surface.

**Nutrition lookup priority:** Local USDA D1 (FTS5 search, ~14k foods) → USDA FoodData Central API → AI (user's configured provider)

**Ingredient source linkage** — `source` discriminates provenance; `sourceId` (text, nullable) holds the vendor's external record id (USDA `fdcId` as a decimal string, OFF barcode with leading zeros preserved). `getSourceUrl(source, sourceId)` from `@macromaxxing/db` builds the external link from a per-source registry; `manual`/`ai` have no `sourceId`. Barcode scans are tagged `source: 'openfoodfacts'` (not `manual`). USDA dedup queries on `{ source: 'usda', sourceId }`, not a typed id column.

**Public endpoints (no auth):** `recipe.list`, `recipe.get`, `ingredient.list` — all use `publicProcedure` (auth optional). Authenticated users see their own items in addition to public ones.

**Packaged products ("premades")** — An ingredient with `source: 'label'` and a serving-sized `pcs` unit, created by `ingredient.addFromLabel` (PER-SERVING macros in, per-100 g out). They used to be a `type: 'premade'` recipe wrapped around exactly that ingredient, which held one fact the ingredient did not: how big a serving is. That moved to the `pcs` unit and the wrapper went away, taking with it the `source != 'label'` list filter, the `authoredIngredientSource` enum that existed only to stop agents writing invisible rows, and the "is the package one portion" special-casing in meal-plan UI. A 6-pack is `6 pcs`, so `servings` is gone too. `sourceUrl` moved onto the ingredient so a scanned product keeps its page.

**Recipe images** — Single `image` column stores either an R2 object basename `{recipeId}-{uploadTimestamp}` (R2 upload at `recipes/{basename}`; legacy rows hold the bare recipe ID) or an `http*` URL (external, hotlinked). Keys are versioned per upload because replacing an image must change its URL — R2 serves `Last-Modified` without `Cache-Control`, so browsers heuristically cache a stable URL for ~10% of the object's age with no revalidation. Deletion sites only touch keys prefixed by the owning recipe's ID (`recipe.update` accepts any `rcp_*` string as `image`, so a crafted value must not delete another recipe's object). Upload/delete via raw Hono routes (`POST/DELETE /api/recipes/:id/image`) since tRPC doesn't support multipart. Frontend resolves via `getImageUrl()` from `~/lib/images`. External images show "from hostname" attribution. R2 objects are cleaned up on image removal and recipe deletion. Images extracted from JSON-LD during recipe URL imports.

**Recipe sections** group ingredients with their own steps. `recipe.get` returns ordered `sections` and keeps all ingredients in one list for macro calculations. The editor and Cook mode show unassigned ingredients with the recipe's own steps after the named sections. Removing a section returns its ingredients and steps to the recipe.

**Recipe times** apply to the whole recipe. `prepMinutes` and `cookMinutes` accept whole minutes from zero up. A null value means the time is unknown. The app adds the times when both are known and keeps them fixed when the cook changes the portion count.

**Subrecipes** — Recipes can be added as components of other recipes. `recipeIngredients` rows have either `ingredientId` or `subrecipeId` set (never both). Subrecipe macros are derived from the child recipe's ingredients and scale with portions. Cycle detection prevents circular references.

**Workouts** — Template-based training with checklist-driven session logging:
- **Templates** define exercises with target sets/reps/weight and set modes (working/warmup/backoff/full)
- **Sessions** are instances of templates with pre-filled planned sets — tap to confirm each set
- **Sessions own their plan**: `createSession` snapshots the template into `sessionPlannedExercises`, and the live
  session UI reads ONLY that snapshot (`buildSessionPlan` in src/lib/workouts/sessionPlan.ts). Mid-session edits
  (set mode, per-exercise goal via `updatePlannedExercise`; exercise swap via `replaceSessionExercise`) mutate the
  snapshot, survive refresh, and never touch the template. Template edits do NOT affect running sessions — the
  session→template direction is handled by SessionReview on completion. Exception: per-exercise `note` is read live
  from the template (guidance text, not plan state) and is deliberately editable mid-session from the timer notepad
  (`updateExerciseNote` writes `workoutExercises.note`, so it DOES update the template). Sessions predating the snapshot
  fall back to the template read-only.
- **Set mutations** (add/update/remove with optimistic getSession cache updates incl. optimistic→real id swap) live in
  `useSessionSets` (src/features/workouts/hooks/useSessionSets.ts) — shared by the checklist page and timer mode; rest
  timers are started by the caller, not the mutation
- **Supersets** group exercises via `supersetGroup` integer — rendered as interleaved rounds with transition timers
- **`targetSets` semantics**: warmups are ADDITIVE (a `warmup`/`full` row generates its ramp on top of `targetSets`);
  `backoff`/`full` fold ONE backoff INTO it (`targetSets` 3 → 2 working + 1 backoff at 80% × reps+2). `splitTargetSets`
  in `packages/db/sets.ts` is the single source of truth, used by both the session planner (`generatePlannedSets`) and
  the muscle-load aggregates (`plannedRowContributions`), which price the backoff at its real load rather than the
  row's top-set numbers.
- **A live session's backoff drops off the LAST logged working set, not the row's target** (`backoffFrom` on
  `splitTargetSets`, fed by `buildSessionPlan`). Load 12.5 where the template said 10 and the backoff has to move with
  it, or its number is stale before the set comes up; nothing logged yet → the target stands in. This is also why the
  timer's "next up" editor edits WORKING sets only: warmups and backoffs are derived off the working sets, so they
  follow along on their own, and an edit there could only be honoured by rewriting the target they are computed from
  (which moves sets the lifter never touched, and can only represent numbers that survive a round-trip through the
  weight grid). Typing on a derived set waits until it is the set in hand, where it is logged verbatim.
- **Hard sets** = every non-warmup set. Backoffs count toward MEV/MAV/MRV — every set-count and volume surface
  (`*MuscleLoad`, `muscleGroupStats`, `sessionsByMuscleGroup`, `muscleGroupTrend`, and all `analytics.*` volume
  endpoints) filters `setType !== 'warmup'`. Only progression detection (`analytics.recentPRs`,
  `analytics.stalledExercises`, `lastSessionForExercise`, `exerciseHistory`) restricts to `setType === 'working'`, so a
  sub-maximal backoff can't masquerade as a top-set trend. Don't mix the two definitions in one comparison.
  `isHardSet` in `packages/db/formulas.ts` is the named predicate — use it instead of re-spelling
  `setType !== 'warmup'` inline, so the rule can't drift again. UI volume readouts count hard sets too: a session's
  header total must equal the sum of its per-exercise cards.
- **A weight is per implement; tonnage counts them all.** A pair of 30 kg dumbbells is logged as 30 — that is the
  bell on the rack, and the only number a snapper, a ladder rung, or a set row can mean. Volume asks what left the
  floor, so every `volumeKg` / kg·reps surface multiplies by `implementCount` (`packages/db/weights.ts`): 2 for the
  `dumbbell` and `kettlebell` load classes, 1 for every other. Derived off `exerciseEquipment` rather than stored, so
  there is no column and no backfill — the cost is that a unilateral dumbbell lift counts 2 and there is nothing in
  the schema to tell it apart. Two rules keep this from spreading:
  - **It reaches volume and nothing else.** Never past an e1RM, a warmup/backoff generation, a snap, a ladder, or a
    rendered weight. Double there and every dumbbell PR restates overnight, `isStalledExercise` fires on the
    discontinuity, and the planner prescribes bells that don't exist.
  - **It is resolved where the equipment rows are, not inside the math.** `totalVolume` /
    `summarizeSessionLogs` / `MuscleContribution` take a plain optional `implementCount` (default 1) so
    `packages/db/formulas.ts` stays free of equipment knowledge — it can't import `weights.ts`, which already imports
    it. Callers decorate: `withImplementCount` in `workers/lib/workout-response.ts` (server) and
    `src/lib/workouts/formulas.ts` (client, plus `loggedVolume` for the UI readouts). `plannedRowContributions` is the
    exception and resolves it internally, which is why `PlannedRow.exercise.equipment` is required — a forgotten join
    would silently halve dumbbell volume instead of failing.
  - Every query feeding a volume surface therefore joins `equipment: true` alongside `muscles: true`. In
    `toSessionListItem` the rollup is computed BEFORE `verbose:false` stripping empties that list.
- **Session rollups**: `summarizeSessionLogs` (`packages/db/formulas.ts`) turns per-set logs into
  `{ setCount, hardSetCount, volumeKg, exercises[{ sets, hardSets, volumeKg, topSet }] }`. Both `listSessions` and
  `dashboard.summary` attach it as `summary`, so `SessionCard` renders from either query without re-deriving totals.
  `listSessions` with `verbose:false` returns `logs: []` and leans on the summary — that's an 85% payload cut on real
  data, since every set row otherwise nests a duplicate exercise record. Per-set detail comes from `getSession`.
- **Loadable weights**: every generated load (warmup %, backoff %, strength-standard estimate) goes through a
  `WeightSnapper` (`packages/db/weights.ts`) — never `roundWeight` directly, which is now only its fallback.
  - **The equipment tells you the step, and nothing else does.** `loadClass` picks the one item that carries the weight
    (a dumbbell press needs a bench, but the bench has no grid). Plates go on a bar in PAIRS → 2.5 kg steps, but on a
    dip belt SINGLY → 1.25 kg. There is deliberately no 1.25 kg band for bars: 6.25/13.75/16.25 kg cannot be loaded on
    anything.
  - **A generated weight is NEVER derived from workout_logs.** There was a second layer that read back the weights a
    user had logged per load class ("their gym's real rungs") and snapped warmups to those. It fed on its own output:
    a warmup this app prescribed, then confirmed, became evidence the rack holds that weight — so when a 1.25 kg
    increment briefly shipped, 6.25/8.75/11.25 kg dumbbells were prescribed forever after, long after the increment
    was fixed. Ripped out (`loadWeightLadders`, `workout.weightLadders`, the `ladder` arm of `weightSnapper`). A warmup
    is 60% of the working set rounded to what the equipment steps by; a lifter reading "6 kg" picks up the 6.3 they
    own. Don't reintroduce a feedback loop from logs into prescriptions.
  - **A snapper only ever prices a DERIVED load. A typed one is final** — never snapped, rounded, or round-tripped
    through a derivation, not even onto a weight the gym can load. A logged set is a typed number; so is a target the
    user entered. Only generated warmups, folded backoffs, and estimates go through a snapper.
- **Fatigue tiers** (1-4) on exercises drive dynamic rest duration via `calculateRest` (src/lib/workouts/sets.ts) —
  tier base × goal multiplier + per-rep increment. Retuning the constants shifts `estimateWorkoutDurationSec` too,
  which is user-visible on the dashboard and program sidebar, so update `sets.test.ts` expectations in both blocks.
  Hypertrophy rest must stay clear of 60s at EVERY tier: sub-60s is where short rest measurably costs hypertrophy
  (it truncates volume load on sets 2+), and a prior table put T4 isolation at exactly 60s while its own JSDoc
  cited 60-120s as the evidence-based range.
- **Body map** shows muscle coverage per workout template using exercise-muscle intensity mappings
- **Session review** on completion compares actual vs. planned, offers to update template targets
- **Rest timer** persists globally (nav widget) — shows countdown, overshot time, or session elapsed
- **Timer route** (`/workouts/sessions/:id/timer`) renders as full-screen child route via `<Outlet>`
- Body profile (height/weight/sex) stored in `userSettings`, used for workout validation
- **Locations & equipment**: user-defined locations (Settings > Training Locations) hold an equipment checklist;
  exercises declare required equipment (AND semantics — variants are separate exercises; no equipment rows = bodyweight
  = available everywhere). Templates carry an optional `locationId`; `createSession` snapshots it and
  `updateSessionLocation` changes it per-session without touching the template. Availability warnings
  (`missingEquipment` from `@macromaxxing/db`) render in the template editor rows, exercise search, session banner,
  and replace modal (unavailable suggestions sink + badge). No location selected = no warnings.

**Workout Programs** — Named ordered groupings of workout templates (e.g. PPL):
- One program can be marked active via `userSettings.activeProgramId` (FK ON DELETE SET NULL)
- Dashboard "Up next" cycles within the active program; off-program completions are ignored
- `pickNextWorkout` (src/lib/workouts/programCycle.ts) returns a discriminated `legacy | program | emptyActiveProgram` so the dashboard can render the cycle subtitle ("Day N of M") or an empty-program banner without `if/else` contradictions
- **A skip is an anchor event on the same timeline as a completed session, and the later one wins.** A
  `workout_skips` row moves "Up next" past a workout the user isn't doing; the next completed in-program
  session outranks it by timestamp, so nothing expires the row and nothing has to clear it. Modelling a
  skip as a zero-log session would have been the shortcut, and it would have leaked into every volume,
  PR, and history surface that reads `workoutSessions`. Skips ride along on `dashboard.summary`, so every
  `pickNextWorkout` caller (dashboard, /workouts, the week calendar projection) sees the same cursor.
  `dashboard.summary` scopes them to the ACTIVE PROGRAM'S MEMBERS in SQL, because only those can anchor
  the cycle and `workout_skipWorkout` (MCP) accepts any owned workout — an unscoped `limit 10` would let
  off-program skips push the one that matters out of the payload. **A skip is a program-cycle concept
  only.** Legacy rotation (no active program) has no cursor to hold, so `pickNextWorkout` ignores skips
  there and the dashboard hides the Skip button (`kind === 'program'`) rather than offering one that
  writes a row and moves nothing.
- Editor (`/plans/programs/:id`) drag-reorders draft items and resolves them against the cached `listWorkouts` data each render — sidebar muscle load updates live before save
- Muscle aggregation has two paths:
  - **Client-side** `computeProgramLoad` (src/lib/workouts/programLoad.ts) for the live editor (no round-trip; uses cached `listWorkouts.exercises.muscles`)
  - **Server-side** `programMuscleLoad` tRPC procedure for MCP agents — same shape, computed across the saved cycle
- `updateProgram` does atomic delete-then-chunked-insert via `db.batch([...])` (D1 has no Drizzle transactions; chunk = 20 rows for the 5-col `workout_program_items`)

**PWA** — Installable progressive web app via `vite-plugin-pwa`:
- Workbox precaches all static assets (`js, css, html, ico, png, svg, woff2`) with SPA `navigateFallback` (excludes `/api/`)
- `registerType: 'prompt'` — `ReloadPrompt` component shows update banner when new version is available. `autoUpdate` is intentionally avoided because vite-plugin-pwa forces `skipWaiting` + `clientsClaim` in that mode and reloads the page mid-session, which would interrupt in-progress workout logging.
- `cleanupOutdatedCaches: true` so activating a new SW drops stale precache entries (prevents unbounded cache growth across deploys)
- `public/self-heal.js` (loaded synchronously in `<head>` via `src/root.tsx`) catches `<script>/<link>` load failures for `/assets/*` paths (the symptom of a stale SW or browser cache referencing a removed hashed chunk), unregisters the SW, clears caches, and reloads with a `_v=<timestamp>` cache-bust param. Guards: skips when offline, skips when already on a `_v=` URL to prevent reload loops. This is the recovery path when the React bundle itself can't run — the in-app `ReloadPrompt` banner needs the bundle to render, so a fully stuck client needs the HTML-level watchdog.
- Full web manifest with icons (64, 192, 512, maskable) for home screen install
- `display: 'standalone'` for native app feel
- Optional rest alerts use Web Push when online so delivery survives an app close or phone lock. Pages Functions only produce delayed queue messages; `workers/rest-notifications/` is the separate consumer. `public/sw-custom.js` validates the versioned opaque payload and owns the fixed notification copy. If the device is offline when a rest starts, or server scheduling fails before acceptance, `useRestAlerts` arms the existing page-local timeout instead; an accepted server job never gets an immediate local duplicate. Delivery is intentionally at-most-once: the consumer sets `max_retries = 0` and acknowledges every message, so a consumer or provider failure can miss an accepted alert instead of delivering it late after the rest.
- **A notification tap needs three landing routes, because iOS honours none of them reliably.** A
  backgrounded home-screen app is resumed on the screen it was left on: `clients.openWindow`'s path is
  ignored and a `postMessage` to a frozen page is dropped, so a tap looks like it did nothing. So
  `public/sw-custom.js` PARKS the target in Cache Storage (`push-route` / `/__push-route`) before it posts
  or focuses, and `usePushRouting` claims it on mount and on `visibilitychange`. The parked copy expires
  after 2 minutes and reading it spends it, so a tap cannot land twice or hours late. Keep all three:
  the message keeps an in-progress session alive, `openWindow` covers a cold start, and the park covers iOS.

**MCP Server** — Exposes annotated tRPC procedures as MCP tools via `@modelcontextprotocol/sdk`. Two auth paths on the same `/api/mcp` endpoint:
- **Clerk OAuth** (Claude.ai custom connectors, Cursor, VS Code, etc.) — Clerk acts as OAuth 2.1 authorization server via Dynamic Client Registration. `@clerk/mcp-tools` generates the RFC 9728 protected-resource metadata and proxies Clerk's RFC 8414 auth-server metadata. On 401, the `WWW-Authenticate` header points clients to the resource metadata URL.
- **Personal access tokens** (Claude Code CLI, scripts) — bearer token from Settings > API Tokens.

Stateless mode (new server per request). Only procedures with `.meta({ description })` are exposed. Tool names follow the pattern `namespace_method` (e.g., `recipe_list`). Requires `nodejs_compat` flag in `wrangler.toml` (for `Buffer` used by `@clerk/mcp-tools`).

**Directory listing requirements** (ChatGPT plugin directory + Claude Connectors Directory both check these on the live server):
- Every tool has a `title`, derived from its path (`mealPlan.logMeal` → `Meal Plan: Log Meal`) unless `.meta({ title })` overrides it. It is sent both top-level and as `annotations.title`.
- `openWorldHint` must match reality: any exposed procedure that calls USDA, an AI provider or a caller-given URL sets `.meta({ openWorld: true })`. Reviewers compare the hints with what the tool does.
- The widget resource declares `_meta.ui.csp` (empty, the widget fetches nothing) and `openai/widgetDomain`. Never set `_meta.ui.domain`: Claude reads it as its `{hash}.claudemcpcontent.com` sandbox origin, so a plain site URL there breaks rendering in Claude. UI tools carry `outputSchema` because ChatGPT review requires one wherever `structuredContent` ships.
- `/.well-known/openai-apps-challenge` serves `OPENAI_APPS_CHALLENGE` as plain text for ChatGPT domain verification.
- **Submission package:** `listing/openai/` holds the portable plugin ZIP contents (`plugin.json` + `mcp.json` for `https://macromaxxing.com/api/mcp` with Clerk OAuth+DCR, `assets/` icons, `skills/get-started/` onboarding skill). Zip its contents, not the folder. Per-tool annotation justifications live in `listing/annotation-justifications.json`, generated from the registry by `workers/functions/lib/generate-listing-annotations.ts` (run via vite-node); `workers/functions/lib/listing.test.ts` guards manifest limits, icons, OAuth settings, the 5 positive / 3 negative review cases, and justification sync with `extractMcpTools`. Reviewer credentials and the demo recording are dashboard-side steps; see `listing/README.md`.

**MCP Apps interactive widgets** — UI-enabled tools render inline in Claude (Desktop / claude.ai custom connector) via the MCP Apps extension (`@modelcontextprotocol/ext-apps`). ONE shared HTML resource `ui://macromaxxing/widgets.html` serves every widget; the server ships `structuredContent { widget, data }` and the shell mounts the matching React view. **Maximum reuse:** the widget mounts the SAME app components (e.g. `MuscleLoadPanel`/`BodyMap`) — the in-Claude preview can't drift from the app. Non-writing/read-only by design (hover interactivity is free; no back-channel tool calls).
- **Registry:** `UI_TOOLS` in `workers/functions/lib/mcp.ts` maps `toolName → { widget, map }` (result→data mapper). UI tools get `_meta.ui.resourceUri` via `registerAppTool`; every other tool stays text-only (`content[]` fallback preserved — hosts that can't render UI are unaffected). Pure derivation helpers live in `mcp-tools.ts` (split out so `mcp.test.ts` doesn't import the generated `WIDGET_HTML`).
- **Source** in `src/mcp-widgets/` (app React code — `~`-aliased, typechecked by `typecheck:app`). `widget.tsx` boots the ext-apps `App`; presentational views (`MuscleLoadWidgetView`) are separate so the render fixture mounts them without the bootstrap.
- **Build:** `yarn generate:widget` (`scripts/build-widgets.ts` → `vite.widget.config.ts`) bundles React+Tailwind, inlines it into `workers/functions/widgets/widgets.generated.ts` (`export const WIDGET_HTML`). Gitignored codegen artifact wired into `generate:*`, so `yarn generate` (setup action + conductor-setup + typecheck) builds it — no CI/deploy edits needed. Current widget: `workout_workoutMuscleLoad → muscleLoad`. Add one = one `UI_TOOLS` entry + one `WidgetPayload` variant + one branch in `widget.tsx`. Verify a render with `scripts/verify-widget.ts` (Vite fixture → inlined HTML → headless screenshot).

Two model-orientation channels, both in `workers/functions/lib/mcp-instructions.ts`:
- **`MCP_INSTRUCTIONS`** — passed to the `McpServer` constructor (`instructions` option), returned in the `initialize` handshake and surfaced by clients automatically (no tool call). GLOBAL (identical for every user, re-sent each handshake) so it holds only the irreducible frame + the few tool caveats agents get wrong. Keep it tight — it is paid on every connection. Strictly user-agnostic: never put one user's body metrics, program, or preferences here (it broadcasts to all clients).
- **`WORKOUT_GUIDE`** — long-form conventions reference returned on demand by the no-arg `workout.guide` query (tool `workout_guide`). Depth the always-on instructions shouldn't carry. Per-user state (active program, sessions, body metrics) is pulled live from data tools, not encoded here.

All list pages show public content with "All" / "Mine" filter chips. User's own items have accent border and "yours" badge. Edit/delete only available for owned items.

## Gotchas

Silent failures and runtime-only issues — things `yarn check` won't catch.

**Cloudflare / D1**
- Secrets live in the CF dashboard, never as `[vars]` in `wrangler.toml` (collision causes "Binding name already in use" on deploy)
- Cloudflare Pages can produce Queue messages but cannot consume them. Rest alerts therefore deploy `macromaxxing-rest-notifications` before the Pages producer. The deploy workflow requires matching `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` GitHub secrets for the consumer; the Pages project keeps the same pair in its Cloudflare dashboard environment.
- **`web-push`'s `sendNotification` cannot run on workerd.** It posts through `node:https`, which answers
  `[unenv] https.request is not implemented yet`, so every send throws and the catch reads it back as a
  provider rejection. The library's crypto is fine there, so `generateRequestDetails` builds the encrypted
  body plus VAPID headers and `fetch` puts them on the wire (`workers/functions/lib/web-push.ts`). Unit tests
  pass either way because they stub the transport; only a real device shows the failure.
- `worker-configuration.d.ts` is gitignored and regenerated by `yarn generate:wrangler` (which runs as part of `yarn generate` → `yarn check`/`yarn build`). The script invokes `wrangler types --env-file .dev.vars.template` against the committed `workers/.dev.vars.template` (placeholder values) so output is identical locally and in CI regardless of which secrets the dev has in `.dev.vars`. Resolves [workers-sdk#11038](https://github.com/cloudflare/workers-sdk/issues/11038); previously the file was committed with locally-generated content, which forced wrangler/workerd version drift to show up as huge diffs and broke CI any time the file got regenerated without `.dev.vars`. **Don't drop the `--env-file` flag** — without it wrangler reads `.dev.vars` (drifting per-machine) and the output stops being reproducible.
- CI needs `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` — the latter bypasses `/memberships` which fails with scoped tokens
- `wrangler d1 execute --file` resolves paths from the workspace wrangler runs in, not cwd. Use absolute paths in scripts.
- **Wrangler `d1 migrations apply` only reads flat `*.sql` files** — Drizzle v1 beta generates `<tag>/migration.sql` subdirectories that wrangler silently skips. `yarn db:generate` runs a post-step (`db:flatten`) that copies each `<tag>/migration.sql` → `<tag>.sql` with `IF NOT EXISTS` added to `CREATE TABLE`/`CREATE INDEX` statements (makes migrations idempotent if tracking drifts). Both the subdirs (for drizzle-kit) and flat copies (for wrangler) are committed. After `db:generate`, always commit the new flat `.sql` file alongside the subdirectory.
  - **Wrangler applies flat files in name order, and the first six predate the timestamp prefix.** The initial
    schema must stay `0000_motionless_scorpion`: the Drizzle v1 upgrade once renamed it to `20260204121118_…`,
    which sorted it after `0001`–`0005`, so a fresh `yarn db:migrate` hit `no such table: recipes`. Production
    never noticed, because it only runs the migrations it has not recorded yet. Never rename `0001`–`0005`: their
    `ALTER TABLE` statements are not idempotent, and production would run them again under the new names.
- D1 supports FTS5 but Drizzle can't model it — use raw SQL migrations + `db.all()` queries
- `wrangler d1 export` errors on virtual tables (FTS5). Use `d1 time-travel` for backups instead.
- D1 has no Drizzle transactions — use `db.batch([stmt1, stmt2])` for atomic multi-statement writes
- **Changing a column (nullability, type) makes drizzle-kit rebuild the table: `CREATE __new_x` → copy →
  `DROP TABLE x` → rename. On a table others reference, that `DROP` deletes their rows.** SQLite runs an
  implicit `DELETE FROM` first, which fires every child's `ON DELETE CASCADE`, and the generated
  `PRAGMA foreign_keys=OFF` does *not* save you: D1 scopes PRAGMAs to the current transaction, and
  `wrangler d1 migrations apply` does not run a migration file as one. (`wrangler d1 execute --file`
  does, so a rehearsal through `execute` passes while the real deploy destroys data — this exact
  discrepancy already cost the prod `meal_plan_inventory`/`meal_plan_slots` rows once, recovered with
  `d1 time-travel restore`.) **Copy the children into scratch tables inside the migration and
  `INSERT OR IGNORE` them back after the rename** — see `20260805203035_colossal_wallow.sql`. That is
  correct whether or not the cascade fires. Also re-add the `NOT NULL` drizzle-kit now omits from
  `id text PRIMARY KEY`; SQLite lets a TEXT primary key be null without it.
  **To rehearse one honestly**: `wrangler d1 export --table ...` a copy, then replay the migration
  through `node:sqlite` splitting on `--> statement-breakpoint` and re-asserting `PRAGMA
  foreign_keys=ON` before EACH statement. Feeding the file to the `sqlite3` CLI runs it as one
  transaction, so the `foreign_keys=OFF` holds and the cascade you are trying to catch never fires.
  Assert on conserved quantities (row counts, and the gram weight behind each slot), not on shape.
- D1 has a 100-bound-param limit per statement; insert chunk size = `floor(100 / cols)` (10 cols → 10 rows)

**MCP Apps widgets**
- The Pages Functions bundler is **wrangler/esbuild, not Vite** — so Vite's `?raw` import (how the upstream MCP Apps pattern loads widget HTML) does **not** work here. `scripts/build-widgets.ts` emits a `.ts` module (`export const WIDGET_HTML = "…"`) that the Function imports as a plain string. Don't switch it to `?raw`.
- The widget Vite build roots at `src/mcp-widgets/`, so Tailwind v4 auto-detection misses the app components the widget mounts (`BodyMap`, `MuscleLoadPanel`, …). `src/mcp-widgets/widget.css` declares `@source "../features"` + `@source "../components"` explicitly — without them, utilities used only in those trees (`h-52`, `h-2`, `bg-surface-2`) are absent and the layout silently collapses (`yarn check` won't catch it; only a render will).
- The app is **dark-only** (no `.dark` variant / light palette in `index.css`), so the widget needs no theme toggle — widget.css paints `--color-surface-0` so the card is readable on any host chat surface.
- The generated `widgets.generated.ts` is imported by `mcp.ts` but NOT by any test — the pure tRPC→MCP helpers live in `mcp-tools.ts`. Keep it that way: if a test imports the generated module, `yarn check`'s parallel `test` races the `generate` that builds it.

**CF Pages routing**
- Pages Functions route by filesystem path. `functions/api/[[route]].ts` only receives `/api/*` — Hono routes for paths outside that prefix silently fall through to SPA. New top-level paths need a new file at the literal path (e.g. `functions/.well-known/oauth-authorization-server.ts`). Dotted directory names work, and so do dotted file names: wrangler strips only the last extension, so `ai-catalog.json.ts` serves `/ai-catalog.json`. A file under `functions/api/` (e.g. `api/mcp/server-card.ts`) takes precedence over `api/[[route]].ts` and skips Hono entirely.
- Pages Function responses without a `Cache-Control` header get Cloudflare's default browser TTL injected (`max-age=14400`). Synthetic error responses must set `Cache-Control: no-store` explicitly — a cacheable 404 from the `[[catchall]]` during a deploy window poisons the client's HTTP cache for 4h and blocks every SW precache retry (browser stuck on old version, no update banner).

**React Router framework mode (SPA)**
- `ssr: false` in `react-router.config.ts` — RR still pre-renders the root route at build time to generate `workers/dist/client/index.html`. Anything in `root.tsx` that touches browser-only APIs (e.g. `indexedDB` via `persistQueryClient`) must be gated behind `if (!import.meta.env.SSR) { ... }` or moved to `useEffect`, otherwise the prerender phase throws.
- Build output is `<buildDirectory>/client/` — the `client/` subfolder is structural and can't be flattened. We set `buildDirectory: 'workers/dist'` in `react-router.config.ts` and `pages_build_output_dir = "dist/client"` in `workers/wrangler.toml` to align CF Pages with RR's output.
- `vite-plugin-pwa` runs **before** RR emits `index.html` and the `assets/manifest-*.js` chunk, so neither lands in Workbox's precache (vite-plugin-pwa#809). Two-part fix: `additionalManifestEntries: [{ url: 'index.html', revision: <placeholder> }]` in `vite.config.ts` for the SPA shell, plus `scripts/fix-sw.ts` (postbuild) that (a) replaces that placeholder with the md5 of the emitted `index.html` and (b) finds the hashed `manifest-*.js` chunk and patches it into `precacheAndRoute([...])` in `sw.js`. Without both, `createHandlerBoundToURL("index.html")` throws `non-precached-url` at runtime and silently breaks every Workbox `runtimeCaching` strategy after that line. **The index.html revision MUST be a content hash, never a build timestamp (`Date.now()`)** — a timestamp makes every build produce a byte-different `sw.js`, so every deploy (even no-op client builds, which auto-deploy on each push to `main`) registers a "new" SW and re-fires the `ReloadPrompt` "New version available" banner indefinitely.
- Inline `<script>` tags in `root.tsx` `<head>` are blocked by build hooks. Self-heal + standalone-viewport scripts live as static files in `public/` and load via `<script src="/...">` — RR doesn't add `defer` so they run synchronously before the React bundle, which is the order the self-heal listener needs.
- `react-router build` requires a server runtime even in SPA mode (`@react-router/node` in dependencies, not devDependencies — RR's auto-detection looks at the dependencies field). Without it: `Could not determine server runtime` at typegen/build.
- `routes.ts` uses `flatRoutes()` from `@react-router/fs-routes` over `src/routes/`. Flat-file convention: `recipes.$id.tsx` = `/recipes/:id`; `recipes.$id_.cook.tsx` (trailing underscore) = `/recipes/:id/cook` as a sibling, NOT nested under the `:id` parent. Without the trailing underscore, RR nests cook inside an Outlet on the editor page.
- Test runs need `reactRouter()` gated off (`!process.env.VITEST`) in `vite.config.ts` plugins array, otherwise vitest tries to resolve route modules and fails.

**MCP server**
- Use `CfWorkerJsonSchemaValidator` from `@modelcontextprotocol/sdk/validation/cfworker` (Workers can't use AJV — dynamic eval). Needs `@cfworker/json-schema` peer dep.
- Short-circuit `GET` and `DELETE` on `/api/mcp` with `405 Method Not Allowed` + `Allow: POST` **before** the SDK runs. The stateless SSE handler hangs the CF runtime; spec-compliant clients fall back to POST-only JSON-RPC.
- **Clerk's `/oauth/authorize` answers 302 for every scope set, valid or not.** The check runs one hop later: `/oauth/authorize/continue` redirects to the client with `invalid_scope` before any sign-in, so curl that hop to test a scope set without a session. What passes depends on how the client registered, and Clerk's metadata advertises more than a scope-less DCR client holds (see `MCP_OAUTH_SCOPES`).
- **A wrapped input schema silently erases every filter from the tool contract.** `.input(z.object({…}).optional())` is the natural way to make a filter bag optional for tRPC callers, but the SDK's `normalizeObjectSchema` only recognises a raw shape or a schema whose `def` carries a `shape` — a `ZodOptional`/`ZodDefault` has neither, so it returns undefined and `registerTool` publishes `EMPTY_OBJECT_JSON_SCHEMA`. The tool then advertises `{"type":"object","properties":{}}`, agents can't pass `window`/`search`/`limit`, and the only symptom is unfiltered full dumps. `unwrapInputSchema` in `mcp-tools.ts` strips the wrappers at extraction time — don't reintroduce an `as any` on `inputSchema` that would hide the next instance. Note `z.toJSONSchema()` converts wrapped schemas *correctly*, so a test that asserts against it will not catch this; assert the extracted schema is a `ZodObject`.

**Drizzle ORM v1**
- `defineRelations` replaces separate `relations()` calls (`fields/references` → `from/to`, `relationName` → `alias`)
- `r.one` defaults to `optional: true` — set `optional: false` on relations whose FK column is `.notNull()` to avoid `T | null` in loaded relations
- Subquery `in` doesn't accept builders directly: `{ id: { RAW: t => inArray(t.id, sub) } }`
- Migration folder is one directory per migration (`tag/migration.sql` + `tag/snapshot.json`), no `meta/_journal.json`
- `drizzle-kit` drops `ON DELETE` from `ALTER TABLE ... ADD ... REFERENCES`. New tables in `CREATE TABLE` are fine, but additive `ALTER TABLE` columns need a manual edit to re-add `ON DELETE SET NULL` (or whichever) after `REFERENCES x(id)`.
- `drizzle-kit` emits `snapshot.json` with 2-space indent; biome formats with tabs. Run `yarn fix` after `yarn db:generate` or expect a lint failure on the snapshot.
- **drizzle-zod blocked on Workers** — hand-written mutation Zod schemas (`insertRecipeSchema`, `createIngredientSchema`, exercise create input, etc.) have TODOs to collapse to `createInsertSchema` once [drizzle-orm#5192](https://github.com/drizzle-team/drizzle-orm/pull/5192) lands (Buffer type detection for Cloudflare Workers). That unlocks mutation codegen only. **It does not unlock auto-gen list filters** — agents need joins (`muscleGroup`, equipment), tenant rules (`OR` public/owned), computed fields, and D1 param limits that do not fall out of `createSelectSchema`. Prefer shared Zod helpers (`windowInput`, search, pagination) wired per list endpoint — not a generic column-filter DSL.

**Backend / tRPC**
- Ownership checks belong on **all** mutations including sub-resources (`addIngredient`, `updateIngredient`, `removeIngredient`, `addSubrecipe`) — not just top-level CRUD. Three distinct things need checking, and owning the parent covers only the first:
  1. **The row you're writing** — `update`/`delete` must carry `userId` in the `WHERE`, or assert first. A bare `eq(table.id, input.id)` is an IDOR.
  2. **Any id in the input that becomes a foreign key** — `updateSlot`'s `inventoryId`, `updateWorkout`'s `locationId`. Owning the row you're editing says nothing about where you're pointing it. Re-parenting onto another tenant's row can inject data into *their* view (meal-plan slots load through their inventory row, not their plan).
  3. **Any id you'll read back joined** — `mealPlan.addToInventory`/`logMeal` take a `recipeId` that `mealPlan.get` returns as a full recipe with ingredients, so an unchecked one bypasses `recipe.get`'s `isPublic || isOwner` guard. `assertRecipeVisible` in routes/mealPlans.ts.
- Always index foreign keys on new tables: `t => [index('table_fk_idx').on(t.fkColumn)]`
- `userSettings` rows are NOT auto-created on signup. Mutations writing to it must upsert or call `ensureUserSettingsRow(userId)` first; bare `UPDATE` silently no-ops for new users.
- Pure utility functions (date helpers, math, formatting) go in `src/lib/`, not feature-specific `utils/` folders
- `workers/` workspace cannot import from `src/` (separate tsconfig + Workers runtime). Pure logic shared between frontend and backend lives in `packages/db/` (precedent: `packages/db/formulas.ts` for workout math, `packages/db/muscle-load.ts` for muscle aggregation). The frontend re-exports via `src/lib/workouts/formulas.ts` so existing `~/lib/workouts/formulas` imports keep working.

**CI / build**
- Builds that resolve version via `git describe --tags` need `fetch-depth: 0` on `actions/checkout`. Default is shallow → `git describe` throws → silent fallback to default version string.
- `prek install` only sets up pre-commit, not pre-push. Prek's `priority` field allows parallel hook execution at the same priority.
- `wrangler pages deploy` auto-pulls the git HEAD commit message and ships it to the CF API in a path that mangles multibyte UTF-8, failing with `Invalid commit message, it must be a valid UTF-8 string. [code: 8000111]` — the bytes ARE valid UTF-8; wrangler's serialization isn't. Commit messages (subject + body + footer) are enforced ASCII-only via `commitlint.config.js`. Don't relax this without also wiring `--commit-message="$(git log -1 --format=%s)"` into the deploy workflow.

**Yarn 4** — `yarn workspaces foreach` needs `run`: `yarn workspaces foreach --all --parallel run typecheck`. Also: `yarn workspace <name> <bin> --env-file path` is intercepted by Node 24's own `--env-file` parser and fails with `node: <path>: not found` even though `<bin> --env-file path` works directly. Wrap the binary in a script field on the workspace's package.json (e.g. `"generate:wrangler": "wrangler types --env-file .dev.vars.template"`) and call via `yarn workspace <name> run generate:wrangler`.

**Zustand** — never subscribe to the entire store (`const store = useStore()` infinite-loops any effect with `store` in deps). Selectors only: `useStore(s => s.field)` for reactive state, `useStore.getState().action()` for callbacks.

**tRPC mutations in dep arrays** — `useMutation()` ends in `return { ...result, mutate, mutateAsync }`, a fresh object literal every render; the callables inside it (`mutate`, `mutateAsync`, `reset`) are the stable parts. A `useCallback`/`useEffect` that lists the mutation object re-runs on every render, and that propagates down any callback chain built on it. Destructure (`const { mutate: saveNote } = trpc.x.useMutation()`) and depend on that. Anything under timer mode is the loud case — it re-renders at ~30fps (`useElapsedTimer`), so an unstable dep turns a once-on-open `focus()` into a focus trap and makes a `() => () => flushAll()` unmount cleanup fire every frame.

**html5-qrcode** — `scanner.stop()` throws **synchronously** (not as a rejected Promise) if the scanner never reached RUNNING. React Strict Mode's dev double-mount triggers this every time: first mount's cleanup fires before async `start()` resolves. A bare `.stop().catch()` won't catch the sync throw — wrap the whole call in `try/catch` in the effect cleanup of `BarcodeScanner.tsx`.

**CSS**
- `field-sizing: content` for auto-sizing inputs to their content (no JS sizing or fixed widths)
- In `table-layout: auto`, changing column width on hover (even via `min-w`) recalculates every row. Hover styles in table cells should be opacity/color only.
- **Bottom-anchored `position: fixed` chrome needs `transform-gpu` on iOS 26.** Safari 26 lays such an element
  out correctly but PAINTS it in the wrong place — Web Inspector reports the right frame while the bar renders
  partway up the screen and drifts with the scroll. It's a compositing desync, not a layout bug, and it hits
  many sites (the [Mastodon report](https://github.com/mastodon/mastodon/issues/36144) names LinkedIn). Forcing
  the element onto its own compositing layer hands positioning to the compositor and dodges the broken paint
  path; `transform: translateZ(0)` (Tailwind `transform-gpu`) is the confirmed fix, and `will-change: transform`
  or `z-index: 0` work too. Applied to the mobile tab bar in `Nav.tsx` — don't strip it as dead styling.
  - **Fix this at the compositing layer, not the layout layer.** Converting the app to a non-scrolling shell
    (`body { overflow: hidden }` + an inner scroller) also hides the symptom, but it stops mobile browsers
    auto-collapsing their own chrome — they only do that when the DOCUMENT scrolls — so it trades ~44px of
    screen height and a `window.scrollY`/`ScrollRestoration` rewrite for a one-line CSS problem. That was
    tried and reverted; don't reach for it again.
  - **`viewport-fit=cover` + `env(safe-area-inset-*)` padding was also tried and reverted — it moves the tab
    bar UP.** The reasoning looks sound (cover makes the viewport full-bleed, so `pb-[env(...)]` lands the
    icons in the same absolute spot while the bar's background fills the strip below) but it only holds if
    the viewport really does become full-bleed. On iOS it didn't, so the padding was pure added height and
    the icons rose by one home-indicator — on BOTH surfaces, including the installed PWA whose footer was
    already correct. In-browser there is a strip below the bar where page content shows through; that is a
    separate Safari 26 issue and is NOT worth trading the bar's position for. Nothing in the app reads
    safe-area insets, deliberately. Verify any change here on a real device before shipping — the geometry
    that matters is not reproducible in a headless browser.
- `grid` without an explicit `grid-cols-*` falls back to `grid-auto-columns: auto`, which sizes columns to **max-content**. A child card with `min-w-0 flex-1` + `truncate` won't engage truncation because the column already grew to fit un-truncated text — overflowing the viewport. For vertical card lists, always use `grid grid-cols-1 gap-*` (= `minmax(0, 1fr)`) so the column can shrink to container width.

## After Making Changes

Keep documentation in sync:

- **New routes/features** → Update API Structure section above + README.md
- **New design tokens** → Update Design Tokens section above
- **New components/patterns** → Update Patterns section above
- **New commands** → Update Commands section above + README.md
- **Schema changes** → Update README.md project structure if new tables added
