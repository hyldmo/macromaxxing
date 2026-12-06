import {
	type ApiKeyProvider,
	activitySetting,
	apiTokens,
	chatgptConnections,
	estimateProfileTDEE,
	nutritionGoal,
	resolveActivityLevel,
	resolveMacroTargets,
	userSettings,
	zAiProvider,
	zodTypeID
} from '@macromaxxing/db'
import { TRPCError } from '@trpc/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { AiCredentials } from '../ai-utils'
import {
	CHATGPT_USAGE_URL,
	type ChatGPTEnv,
	chatgptClient,
	chatgptSession,
	disconnectChatGPT,
	listChatGPTModels
} from '../chatgpt'
import { MODELS, NO_AI_PROVIDER_MESSAGE } from '../constants'
import { decrypt, encrypt } from '../crypto'
import type { Database } from '../db'
import { generateToken, hashToken } from '../mcp-auth'
import { trainingHardSetsPerWeek, trainingSessionsPerWeek } from '../training-frequency'
import { protectedProcedure, router } from '../trpc'
import { ensureUserSettingsRow } from '../utils'

async function verifyKey(provider: ApiKeyProvider, apiKey: string) {
	if (provider === 'gemini') {
		const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`)
		if (!res.ok) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid API key' })
	} else if (provider === 'openai') {
		const res = await fetch('https://api.openai.com/v1/models', {
			headers: { Authorization: `Bearer ${apiKey}` }
		})
		if (!res.ok) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid API key' })
	} else {
		const res = await fetch('https://api.anthropic.com/v1/messages', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': apiKey,
				'anthropic-version': '2023-06-01'
			},
			body: JSON.stringify({
				model: MODELS[provider],
				max_tokens: 1,
				messages: [{ role: 'user', content: 'hi' }]
			})
		})
		if (!res.ok) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid API key' })
	}
}

const saveSettingsSchema = z.object({
	provider: zAiProvider,
	apiKey: z.string().min(1).optional(),
	batchLookups: z.boolean().optional(),
	modelFallback: z.boolean().optional()
})

export const settingsRouter = router({
	get: protectedProcedure
		.meta({ description: 'Get user settings (AI provider, body profile)' })
		.query(async ({ ctx }) => {
			const settings = await ctx.db.query.userSettings.findFirst({
				where: { userId: ctx.user.id }
			})
			if (!settings) return null
			return {
				provider: settings.aiProvider,
				hasKey: Boolean(settings.aiApiKey),
				batchLookups: settings.batchLookups,
				modelFallback: settings.modelFallback,
				heightCm: settings.heightCm,
				weightKg: settings.weightKg,
				sex: settings.sex
			}
		}),

	/** Whether this server can offer the ChatGPT plan, and the user's connection if any. */
	chatgpt: protectedProcedure.query(async ({ ctx }) => {
		// Off means no query at all: a deployment that has not run the migration still loads Settings.
		if (!chatgptClient(ctx.env)) return { available: false, usageUrl: CHATGPT_USAGE_URL, connection: null }
		const connection = await ctx.db.query.chatgptConnections.findFirst({
			where: { userId: ctx.user.id }
		})
		return {
			available: true,
			usageUrl: CHATGPT_USAGE_URL,
			connection: connection ? { email: connection.email, model: connection.model } : null
		}
	}),

	/** The models the connected plan offers. Live, because the catalog differs per account and changes. */
	chatgptModels: protectedProcedure.query(async ({ ctx }) => {
		const session = await requireChatGPTSession(ctx)
		return listChatGPTModels(session.accessToken)
	}),

	setChatGPTModel: protectedProcedure
		.input(z.object({ model: z.string().min(1) }))
		.mutation(async ({ ctx, input }) => {
			const session = await requireChatGPTSession(ctx)
			const models = await listChatGPTModels(session.accessToken)
			if (!models.includes(input.model)) {
				throw new TRPCError({ code: 'BAD_REQUEST', message: `${input.model} is not on your ChatGPT plan` })
			}
			await ctx.db
				.update(chatgptConnections)
				.set({ model: input.model })
				.where(eq(chatgptConnections.userId, ctx.user.id))
		}),

	disconnectChatGPT: protectedProcedure.mutation(({ ctx }) =>
		disconnectChatGPT(ctx.db, ctx.user.id, requireSecret(ctx.env), chatgptClient(ctx.env))
	),

	// userSettings rows aren't created on signup, so the profile/target queries answer with
	// blanks rather than null — a first-time user must still be able to fill the form in.
	getProfile: protectedProcedure.query(async ({ ctx }) => {
		const settings = await ctx.db.query.userSettings.findFirst({
			where: { userId: ctx.user.id }
		})
		return {
			heightCm: settings?.heightCm ?? null,
			weightKg: settings?.weightKg ?? null,
			age: settings?.age ?? null,
			sex: settings?.sex ?? 'male'
		}
	}),

	saveProfile: protectedProcedure
		.input(
			z.object({
				heightCm: z.number().min(100).max(250).nullable(),
				weightKg: z.number().min(30).max(300).nullable(),
				// Optional, not just nullable: a PWA bundle cached before this field shipped still
				// posts {heightCm, weightKg, sex}, and an omitted age must leave the column alone
				// rather than 400 the whole save.
				age: z.number().int().min(10).max(120).nullish(),
				sex: z.enum(['male', 'female'])
			})
		)
		.mutation(async ({ ctx, input }) => {
			await ensureUserSettingsRow(ctx.db, ctx.user.id)
			await ctx.db.update(userSettings).set(input).where(eq(userSettings.userId, ctx.user.id))
		}),

	getTargets: protectedProcedure
		.meta({
			description:
				"Get the user's daily macro targets (kcal/protein/carbs/fat/fiber) and TDEE. Pass nutritionGoal (cut, maintain, or bulk) to preview that goal without changing saved settings; omit it to use the saved goal."
		})
		.input(
			z
				.object({
					nutritionGoal: nutritionGoal.exclude(['custom']).optional()
				})
				.optional()
		)
		.query(async ({ ctx, input }) => {
			const [settings, sessionsPerWeek, hardSetsPerWeek] = await Promise.all([
				ctx.db.query.userSettings.findFirst({ where: { userId: ctx.user.id } }),
				trainingSessionsPerWeek(ctx.db, ctx.user.id),
				trainingHardSetsPerWeek(ctx.db, ctx.user.id)
			])
			const targetNutritionGoal = input?.nutritionGoal ?? settings?.nutritionGoal ?? null
			const profile = settings && {
				...settings,
				nutritionGoal: targetNutritionGoal,
				trainingSessionsPerWeek: sessionsPerWeek,
				trainingHardSetsPerWeek: hardSetsPerWeek
			}
			return {
				nutritionGoal: targetNutritionGoal,
				activityLevel: settings?.activityLevel ?? null,
				// Body profile echoed back so the settings form can explain a missing TDEE
				// without a second query.
				heightCm: settings?.heightCm ?? null,
				weightKg: settings?.weightKg ?? null,
				age: settings?.age ?? null,
				sex: settings?.sex ?? 'male',
				/** Drives the `auto` bracket — echoed so the form can preview it without a second query. */
				trainingSessionsPerWeek: sessionsPerWeek,
				/** Drives the carbohydrate floor — echoed for the same reason. */
				trainingHardSetsPerWeek: hardSetsPerWeek,
				/** What `auto` currently resolves to; equal to `activityLevel` for the fixed brackets. */
				resolvedActivityLevel: profile ? resolveActivityLevel(profile) : null,
				tdee: profile ? estimateProfileTDEE(profile) : null,
				/** What every surface renders against — derived unless the goal is `custom`. */
				targets: profile ? resolveMacroTargets(profile) : null
			}
		}),

	saveTargets: protectedProcedure
		.input(
			z.object({
				nutritionGoal: nutritionGoal.nullable(),
				activityLevel: activitySetting.nullable(),
				// Only read back when nutritionGoal is 'custom'; ignored for derived goals.
				targetKcal: z.number().min(0).max(20000).nullable(),
				targetProtein: z.number().min(0).max(1000).nullable(),
				targetCarbs: z.number().min(0).max(2000).nullable(),
				targetFat: z.number().min(0).max(1000).nullable(),
				targetFiber: z.number().min(0).max(500).nullable()
			})
		)
		.mutation(async ({ ctx, input }) => {
			await ensureUserSettingsRow(ctx.db, ctx.user.id)
			await ctx.db.update(userSettings).set(input).where(eq(userSettings.userId, ctx.user.id))
		}),

	save: protectedProcedure.input(saveSettingsSchema).mutation(async ({ ctx, input }) => {
		const existing = await ctx.db.query.userSettings.findFirst({
			where: { userId: ctx.user.id }
		})

		const toggleUpdates = {
			...(input.batchLookups !== undefined && { batchLookups: input.batchLookups }),
			...(input.modelFallback !== undefined && { modelFallback: input.modelFallback })
		}

		// The plan's credential is the OAuth grant, so switching to it needs a connection, not a key.
		// Any saved API key stays put for switching back.
		if (input.provider === 'chatgpt') {
			if (input.apiKey) throw new TRPCError({ code: 'BAD_REQUEST', message: 'The ChatGPT plan takes no API key' })
			const connection = await ctx.db.query.chatgptConnections.findFirst({
				where: { userId: ctx.user.id }
			})
			if (!connection) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Connect your ChatGPT account first' })
			await ensureUserSettingsRow(ctx.db, ctx.user.id)
			await ctx.db
				.update(userSettings)
				.set({ aiProvider: 'chatgpt', ...toggleUpdates })
				.where(eq(userSettings.userId, ctx.user.id))
			return
		}

		// If providing a new key, verify it first
		if (input.apiKey) {
			await verifyKey(input.provider, input.apiKey)

			const encryptionSecret = ctx.env.ENCRYPTION_SECRET
			if (!encryptionSecret) throw new Error('ENCRYPTION_SECRET not configured')

			const { ciphertext, iv } = await encrypt(input.apiKey, encryptionSecret)

			if (existing) {
				await ctx.db
					.update(userSettings)
					.set({ aiProvider: input.provider, aiApiKey: ciphertext, aiKeyIv: iv, ...toggleUpdates })
					.where(eq(userSettings.userId, ctx.user.id))
			} else {
				await ctx.db.insert(userSettings).values({
					userId: ctx.user.id,
					aiProvider: input.provider,
					aiApiKey: ciphertext,
					aiKeyIv: iv,
					aiModel: '',
					...toggleUpdates
				})
			}
		} else if (existing) {
			// Just update provider/toggles if no new key
			await ctx.db
				.update(userSettings)
				.set({ aiProvider: input.provider, ...toggleUpdates })
				.where(eq(userSettings.userId, ctx.user.id))
		} else {
			throw new TRPCError({ code: 'BAD_REQUEST', message: 'API key required for initial setup' })
		}
	}),

	listTokens: protectedProcedure.query(async ({ ctx }) => {
		const tokens = await ctx.db.query.apiTokens.findMany({
			where: { userId: ctx.user.id },
			orderBy: { createdAt: 'desc' }
		})
		return tokens.map(t => ({
			id: t.id,
			name: t.name,
			lastUsedAt: t.lastUsedAt,
			createdAt: t.createdAt
		}))
	}),

	createToken: protectedProcedure
		.input(z.object({ name: z.string().min(1).max(100) }))
		.mutation(async ({ ctx, input }) => {
			const raw = generateToken()
			const hash = await hashToken(raw)
			const [token] = await ctx.db
				.insert(apiTokens)
				.values({
					userId: ctx.user.id,
					name: input.name,
					tokenHash: hash,
					createdAt: Date.now()
				})
				.returning()
			// Return the raw token ONCE. It cannot be retrieved again.
			return { id: token.id, name: token.name, token: raw }
		}),

	deleteToken: protectedProcedure.input(z.object({ id: zodTypeID('atok') })).mutation(async ({ ctx, input }) => {
		await ctx.db.delete(apiTokens).where(and(eq(apiTokens.id, input.id), eq(apiTokens.userId, ctx.user.id)))
	})
})

type AiEnv = ChatGPTEnv & { ENCRYPTION_SECRET?: string }

function requireSecret(env: AiEnv): string {
	if (!env.ENCRYPTION_SECRET) {
		throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'ENCRYPTION_SECRET not configured' })
	}
	return env.ENCRYPTION_SECRET
}

async function requireChatGPTSession(ctx: { db: Database; user: { id: string }; env: AiEnv }) {
	const session = await chatgptSession(ctx.db, ctx.user.id, requireSecret(ctx.env), chatgptClient(ctx.env))
	if (!session) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'ChatGPT is not connected' })
	return session
}

export interface AiSettings {
	credentials: AiCredentials
	batchLookups: boolean
	modelFallback: boolean
}

/**
 * The user's AI credentials, ready to call with: the decrypted API key, or a live ChatGPT plan
 * token (refreshed here when it is close to expiry). Null when nothing usable is set up.
 */
export async function getAiSettings(db: Database, userId: string, env: AiEnv): Promise<AiSettings | null> {
	const secret = requireSecret(env)
	const settings = await db.query.userSettings.findFirst({ where: { userId } })
	if (!settings) return null
	const toggles = { batchLookups: settings.batchLookups, modelFallback: settings.modelFallback }

	if (settings.aiProvider === 'chatgpt') {
		const session = await chatgptSession(db, userId, secret, chatgptClient(env))
		return session && { credentials: { provider: 'chatgpt', ...session }, ...toggles }
	}
	// A row created for the body profile or a program has no key yet.
	if (!settings.aiApiKey) return null
	const apiKey = await decrypt(settings.aiApiKey, settings.aiKeyIv, secret)
	return { credentials: { provider: settings.aiProvider, apiKey }, ...toggles }
}

/** getAiSettings, or the PRECONDITION_FAILED that sends the user to Settings. */
export async function requireAiSettings(ctx: { db: Database; user: { id: string }; env: AiEnv }): Promise<AiSettings> {
	const settings = await getAiSettings(ctx.db, ctx.user.id, ctx.env)
	if (!settings) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: NO_AI_PROVIDER_MESSAGE })
	return settings
}
