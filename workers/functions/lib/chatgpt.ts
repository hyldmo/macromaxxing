import { createOpenAI } from '@ai-sdk/openai'
import type { APICallError } from '@ai-sdk/provider'
import { type ChatGPTConnectResult, chatgptConnections, userSettings } from '@macromaxxing/db'
import { TRPCError } from '@trpc/server'
import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { z } from 'zod'
import { decrypt, encrypt } from './crypto'
import type { Database } from './db'
import { jwksSchema, pkceChallenge, randomToken, verifyIdToken } from './oidc'
import { ensureUserSettingsRow } from './utils'

// Sign in with ChatGPT, plan usage: https://developers.openai.com/siwc
const ISSUER = 'https://auth.openai.com'
/** The resource plan-usage access tokens are minted for. */
const API_BASE = 'https://api.openai.com/v1'
const PLAN_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = ['openid', 'profile', 'email', 'offline_access', 'resource.invoke', PLAN_SCOPE].join(' ')

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'
export const CHATGPT_TRANSACTION_COOKIE = 'chatgpt_oauth'
export const CHATGPT_TRANSACTION_TTL_SECONDS = 10 * 60

/** Refresh this close to expiry, so a token never runs out mid-request. */
const REFRESH_MARGIN_MS = 60_000
/** A token call gives up well inside the lease, so the lease never lapses while a rotation is in flight. */
const TOKEN_REQUEST_TIMEOUT_MS = 10_000
const REFRESH_LEASE_MS = 15_000
const REFRESH_WAIT_MS = 500
/** Long enough to outlast a refresh that runs to its timeout. */
const REFRESH_WAIT_ATTEMPTS = 24
/** Refresh errors that mean the grant is gone, and only a new sign-in brings it back. */
const DEAD_GRANT_ERRORS = new Set([
	'invalid_grant',
	'invalid_refresh_token',
	'token_expired',
	'refresh_token_expired',
	'refresh_token_invalidated',
	'refresh_token_reused'
])

export interface ChatGPTClient {
	clientId: string
	/** Null for a public client, which authenticates with PKCE alone. */
	clientSecret: string | null
}

export interface ChatGPTEnv {
	CHATGPT_CLIENT_ID?: string
	CHATGPT_CLIENT_SECRET?: string
}

/** Null until OpenAI issues this deployment a client. Every ChatGPT surface stays hidden until then. */
export const chatgptClient = (env: ChatGPTEnv): ChatGPTClient | null =>
	env.CHATGPT_CLIENT_ID ? { clientId: env.CHATGPT_CLIENT_ID, clientSecret: env.CHATGPT_CLIENT_SECRET || null } : null

/** A live plan token and the model it runs. */
export interface ChatGPTSession {
	accessToken: string
	model: string
}

// ─── OpenID configuration ───────────────────────────────────────────────────

const openIdConfigSchema = z.object({
	authorization_endpoint: z.url(),
	token_endpoint: z.url(),
	jwks_uri: z.url(),
	revocation_endpoint: z.url().optional()
})
type OpenIdConfig = z.infer<typeof openIdConfigSchema>

let openIdConfig: Promise<OpenIdConfig> | null = null

function discover(): Promise<OpenIdConfig> {
	openIdConfig ??= fetch(`${ISSUER}/.well-known/openid-configuration`)
		.then(async res => {
			if (!res.ok) throw new Error(`ChatGPT OpenID discovery failed with ${res.status}`)
			return openIdConfigSchema.parse(await res.json())
		})
		.catch(err => {
			openIdConfig = null
			throw err
		})
	return openIdConfig
}

// ─── Token endpoint ─────────────────────────────────────────────────────────

const tokenResponseSchema = z.object({
	access_token: z.string(),
	refresh_token: z.string().optional(),
	id_token: z.string().optional(),
	expires_in: z.number(),
	scope: z.string().optional()
})
type TokenResponse = z.infer<typeof tokenResponseSchema>

const oauthErrorSchema = z.object({
	error: z.union([z.string(), z.object({ code: z.string().nullish() })])
})

class TokenRequestError extends Error {
	readonly status: number
	readonly code: string | null

	constructor(status: number, body: unknown) {
		const parsed = oauthErrorSchema.safeParse(body)
		const code = parsed.success
			? typeof parsed.data.error === 'string'
				? parsed.data.error
				: (parsed.data.error.code ?? null)
			: null
		super(`ChatGPT token request failed with ${status}${code ? ` (${code})` : ''}`)
		this.status = status
		this.code = code
	}
}

/** Client authentication: `client_secret_basic` for a confidential client, `none` for a public one. */
function clientHeaders(client: ChatGPTClient): Headers {
	const headers = new Headers({ 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' })
	if (client.clientSecret) {
		const credentials = `${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`
		headers.set('Authorization', `Basic ${btoa(credentials)}`)
	}
	return headers
}

async function tokenRequest(client: ChatGPTClient, params: Record<string, string>): Promise<TokenResponse> {
	const { token_endpoint } = await discover()
	const res = await fetch(token_endpoint, {
		method: 'POST',
		headers: clientHeaders(client),
		body: new URLSearchParams({ ...params, client_id: client.clientId }),
		signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS)
	})
	const body: unknown = await res.json().catch(() => null)
	if (!res.ok) throw new TokenRequestError(res.status, body)
	return tokenResponseSchema.parse(body)
}

// ─── Stored tokens ──────────────────────────────────────────────────────────

const planTokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string() })
type PlanTokens = z.infer<typeof planTokensSchema>
type ConnectionRow = typeof chatgptConnections.$inferSelect

async function sealTokens(tokens: PlanTokens, secret: string): Promise<Pick<ConnectionRow, 'tokens' | 'tokensIv'>> {
	const { ciphertext, iv } = await encrypt(JSON.stringify(tokens), secret)
	return { tokens: ciphertext, tokensIv: iv }
}

const openTokens = async (row: ConnectionRow, secret: string): Promise<PlanTokens> =>
	planTokensSchema.parse(JSON.parse(await decrypt(row.tokens, row.tokensIv, secret)))

/**
 * Revoke a stored grant at OpenAI. Best effort: false when it can't be confirmed, including when
 * the row no longer decrypts (a rotated ENCRYPTION_SECRET), so a caller can still forget it locally.
 */
async function revokeGrant(client: ChatGPTClient, row: ConnectionRow, secret: string): Promise<boolean> {
	try {
		const { revocation_endpoint } = await discover()
		if (!revocation_endpoint) return false
		const { refreshToken } = await openTokens(row, secret)
		const res = await fetch(revocation_endpoint, {
			method: 'POST',
			headers: clientHeaders(client),
			body: new URLSearchParams({
				token: refreshToken,
				token_type_hint: 'refresh_token',
				client_id: client.clientId
			}),
			signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS)
		})
		if (!res.ok) console.warn(`ChatGPT token revocation failed with ${res.status}`)
		return res.ok
	} catch (err) {
		console.warn('ChatGPT token revocation failed', err)
		return false
	}
}

const isFresh = (row: ConnectionRow): boolean => row.accessTokenExpiresAt - REFRESH_MARGIN_MS > Date.now()

// ─── Model catalog ──────────────────────────────────────────────────────────

const catalogEntrySchema = z.object({
	slug: z.string().optional(),
	id: z.string().optional(),
	visibility: z.string().optional()
})
const catalogSchema = z.object({
	data: z.array(catalogEntrySchema).optional(),
	models: z.array(catalogEntrySchema).optional()
})

/** The models this account's plan offers, in catalog order. The catalog differs per account. */
export async function listChatGPTModels(accessToken: string): Promise<string[]> {
	const res = await fetch(`${API_BASE}/models`, { headers: { Authorization: `Bearer ${accessToken}` } })
	if (!res.ok) throw new Error(`ChatGPT model catalog failed with ${res.status}`)
	const { data, models } = catalogSchema.parse(await res.json())
	return (data ?? models ?? [])
		.filter(entry => entry.visibility === undefined || entry.visibility === 'list')
		.flatMap(entry => entry.slug ?? entry.id ?? [])
}

// ─── Authorization code flow ────────────────────────────────────────────────

/**
 * What the browser carries through the round trip, encrypted in an HttpOnly cookie. The callback
 * adds what OpenAI sent back; the signed-in app then finishes the connect from it.
 */
const transactionSchema = z.object({
	userId: z.string(),
	state: z.string(),
	nonce: z.string(),
	verifier: z.string(),
	redirectUri: z.string(),
	expiresAt: z.number(),
	callback: z
		.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() })
		.optional()
})
type Transaction = z.infer<typeof transactionSchema>

async function sealTransaction(transaction: Transaction, secret: string): Promise<string> {
	const { ciphertext, iv } = await encrypt(JSON.stringify(transaction), secret)
	return `${iv}.${ciphertext}`
}

async function openTransaction(sealed: string | undefined, secret: string): Promise<Transaction | null> {
	const [iv, ciphertext] = sealed?.split('.') ?? []
	if (!(iv && ciphertext)) return null
	try {
		return transactionSchema.parse(JSON.parse(await decrypt(ciphertext, iv, secret)))
	} catch {
		return null
	}
}

/**
 * Start a connect: the authorization URL to send the browser to, and the sealed transaction for
 * the cookie. The cookie ties the round trip to this browser. If `state` alone did, someone could
 * start a connect on their own account and send the link to a victim, whose consent would then put
 * the victim's plan on the attacker's account.
 */
export async function beginChatGPTAuthorization(
	client: ChatGPTClient,
	{ userId, redirectUri, secret }: { userId: string; redirectUri: string; secret: string }
): Promise<{ url: string; transaction: string }> {
	const { authorization_endpoint } = await discover()
	const state = randomToken()
	const nonce = randomToken()
	const verifier = randomToken()

	const url = new URL(authorization_endpoint)
	url.search = new URLSearchParams({
		client_id: client.clientId,
		redirect_uri: redirectUri,
		response_type: 'code',
		scope: SCOPES,
		state,
		nonce,
		code_challenge: await pkceChallenge(verifier),
		code_challenge_method: 'S256',
		resource: API_BASE
	}).toString()

	const expiresAt = Date.now() + CHATGPT_TRANSACTION_TTL_SECONDS * 1000
	const transaction = await sealTransaction({ userId, state, nonce, verifier, redirectUri, expiresAt }, secret)
	return { url: url.toString(), transaction }
}

/**
 * The OAuth callback only records what came back. The callback is a cross-site navigation, so it
 * can't tell who is signed in to Macromaxxing right now; finishing the connect waits for the app's
 * own authenticated request. Null when there is no readable transaction.
 */
export async function recordChatGPTCallback(
	sealed: string | undefined,
	params: Record<string, string | undefined>,
	secret: string
): Promise<string | null> {
	const pending = await openTransaction(sealed, secret)
	if (!pending) return null
	const callback = { code: params.code, state: params.state, error: params.error }
	return sealTransaction({ ...pending, callback }, secret)
}

/**
 * Finish a connect for the signed-in user: check the transaction is theirs and still live,
 * exchange the code, verify the ID token, store the grant and make the plan their AI provider.
 */
export async function completeChatGPTAuthorization({
	db,
	client,
	secret,
	userId,
	transaction
}: {
	db: Database
	client: ChatGPTClient
	secret: string
	userId: string
	transaction: string | undefined
}): Promise<ChatGPTConnectResult> {
	const pending = await openTransaction(transaction, secret)
	if (!pending?.callback || pending.expiresAt < Date.now() || pending.callback.state !== pending.state) {
		return 'expired'
	}
	// Someone else signed in to this browser between starting and finishing.
	if (pending.userId !== userId) return 'wrong_account'
	const { code, error } = pending.callback
	if (error) return error === 'access_denied' ? 'denied' : 'failed'
	if (!code) return 'failed'

	try {
		const tokens = await tokenRequest(client, {
			grant_type: 'authorization_code',
			code,
			redirect_uri: pending.redirectUri,
			code_verifier: pending.verifier,
			resource: API_BASE
		})
		// No `scope` in the response means the requested set was granted (RFC 6749 §5.1).
		if (tokens.scope !== undefined && !tokens.scope.split(' ').includes(PLAN_SCOPE)) return 'not_granted'
		if (!(tokens.id_token && tokens.refresh_token)) throw new Error('Token response has no ID or refresh token')

		const { jwks_uri } = await discover()
		const jwks = jwksSchema.parse(await (await fetch(jwks_uri)).json())
		const claims = await verifyIdToken(tokens.id_token, {
			keys: jwks.keys,
			issuer: ISSUER,
			clientId: client.clientId,
			nonce: pending.nonce,
			now: Date.now()
		})

		const [model] = await listChatGPTModels(tokens.access_token)
		if (!model) return 'no_models'

		const previous = await db.query.chatgptConnections.findFirst({ where: { userId } })
		const now = Date.now()
		const connection = {
			subject: claims.sub,
			email: claims.email,
			...(await sealTokens({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token }, secret)),
			accessTokenExpiresAt: now + tokens.expires_in * 1000,
			model,
			// Clearing the lease also voids any refresh of the replaced grant that is still in flight.
			refreshLockedUntil: null,
			updatedAt: now
		}
		await db
			.insert(chatgptConnections)
			.values({ userId, createdAt: now, ...connection })
			.onConflictDoUpdate({ target: chatgptConnections.userId, set: connection })
		await ensureUserSettingsRow(db, userId)
		await db.update(userSettings).set({ aiProvider: 'chatgpt' }).where(eq(userSettings.userId, userId))

		// Connecting again replaces the grant; retire the old one rather than leave it live for 30 days.
		if (previous) await revokeGrant(client, previous, secret)
		return 'connected'
	} catch (err) {
		console.error('ChatGPT connect failed', err)
		return 'failed'
	}
}

// ─── Using the grant ────────────────────────────────────────────────────────

/** The user's plan token, refreshed when it is within a minute of expiry. Null when not connected. */
export async function chatgptSession(
	db: Database,
	userId: string,
	secret: string,
	client: ChatGPTClient | null
): Promise<ChatGPTSession | null> {
	const row = await db.query.chatgptConnections.findFirst({ where: { userId } })
	if (!row) return null
	if (isFresh(row)) return { accessToken: (await openTokens(row, secret)).accessToken, model: row.model }
	if (!client) {
		throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Sign in with ChatGPT is not configured here.' })
	}
	return refreshSession(db, row, secret, client)
}

/**
 * The refresh token rotates and a reused one can be rejected, so only one request refreshes a
 * grant at a time: it takes a lease on the row, and the others wait for the new token.
 */
async function refreshSession(
	db: Database,
	row: ConnectionRow,
	secret: string,
	client: ChatGPTClient
): Promise<ChatGPTSession | null> {
	const now = Date.now()
	const leaseUntil = now + REFRESH_LEASE_MS
	const [lease] = await db
		.update(chatgptConnections)
		.set({ refreshLockedUntil: leaseUntil })
		.where(
			and(
				eq(chatgptConnections.userId, row.userId),
				eq(chatgptConnections.updatedAt, row.updatedAt),
				or(isNull(chatgptConnections.refreshLockedUntil), lt(chatgptConnections.refreshLockedUntil, now))
			)
		)
		.returning({ userId: chatgptConnections.userId })
	if (!lease) return awaitRefresh(db, row.userId, secret)

	// Every write below needs this lease still in place. A reconnect clears it, so a refresh of the
	// replaced grant that finishes late can't overwrite or delete the new one.
	const leaseHeld = and(
		eq(chatgptConnections.userId, row.userId),
		eq(chatgptConnections.refreshLockedUntil, leaseUntil)
	)
	try {
		const { refreshToken } = await openTokens(row, secret)
		const tokens = await tokenRequest(client, {
			grant_type: 'refresh_token',
			refresh_token: refreshToken,
			resource: API_BASE
		})
		await db
			.update(chatgptConnections)
			.set({
				...(await sealTokens(
					{ accessToken: tokens.access_token, refreshToken: tokens.refresh_token ?? refreshToken },
					secret
				)),
				accessTokenExpiresAt: now + tokens.expires_in * 1000,
				refreshLockedUntil: null,
				updatedAt: Date.now()
			})
			.where(leaseHeld)
		return { accessToken: tokens.access_token, model: row.model }
	} catch (err) {
		if (err instanceof TokenRequestError && err.code && DEAD_GRANT_ERRORS.has(err.code)) {
			await db.delete(chatgptConnections).where(leaseHeld)
			throw expiredConnectionError(err)
		}
		await db.update(chatgptConnections).set({ refreshLockedUntil: null }).where(leaseHeld)
		throw err
	}
}

const expiredConnectionError = (cause: unknown) =>
	new TRPCError({
		code: 'PRECONDITION_FAILED',
		message: 'Your ChatGPT connection has expired. Connect it again in Settings.',
		cause
	})

async function awaitRefresh(db: Database, userId: string, secret: string): Promise<ChatGPTSession | null> {
	for (let attempt = 0; attempt < REFRESH_WAIT_ATTEMPTS; attempt++) {
		const row = await db.query.chatgptConnections.findFirst({ where: { userId } })
		if (!row) return null
		if (isFresh(row)) return { accessToken: (await openTokens(row, secret)).accessToken, model: row.model }
		await new Promise(resolve => setTimeout(resolve, REFRESH_WAIT_MS))
	}
	throw new TRPCError({ code: 'TIMEOUT', message: 'ChatGPT is still refreshing your connection. Try again.' })
}

/**
 * Forget the grant, after revoking it at OpenAI when possible. `revoked: false` means the grant may
 * still be live there until the user removes Macromaxxing in their ChatGPT settings.
 */
export async function disconnectChatGPT(
	db: Database,
	userId: string,
	secret: string,
	client: ChatGPTClient | null
): Promise<{ revoked: boolean }> {
	const row = await db.query.chatgptConnections.findFirst({ where: { userId } })
	if (!row) return { revoked: true }
	const revoked = client ? await revokeGrant(client, row, secret) : false
	await db.delete(chatgptConnections).where(eq(chatgptConnections.userId, userId))
	return { revoked }
}

// ─── Inference ──────────────────────────────────────────────────────────────

const streamFailureSchema = z.object({ code: z.string().nullish(), message: z.string().nullish() })
type StreamFailure = z.infer<typeof streamFailureSchema>

const terminalEventSchema = z.union([
	z.object({
		type: z.enum(['response.completed', 'response.incomplete']),
		response: z.record(z.string(), z.unknown())
	}),
	z.object({ type: z.literal('response.failed'), response: z.object({ error: streamFailureSchema.nullish() }) }),
	z.object({
		type: z.literal('error'),
		error: streamFailureSchema.optional(),
		code: z.string().nullish(),
		message: z.string().nullish()
	})
])
const TERMINAL_EVENTS = new Set(['response.completed', 'response.incomplete', 'response.failed', 'error'])
const eventTypeSchema = z.object({ type: z.string() })

/** Read a Responses SSE stream up to its terminal event. Null if it ends without one. */
async function readTerminalEvent(body: ReadableStream<Uint8Array>): Promise<unknown> {
	const reader = body.getReader()
	const decoder = new TextDecoder()
	let buffer = ''
	try {
		for (;;) {
			const { done, value } = await reader.read()
			buffer += decoder.decode(value, { stream: !done })
			// SSE lines end in CRLF, LF or CR. Hold back a trailing CR: its LF may arrive in the next chunk.
			const heldCr = !done && buffer.endsWith('\r') ? '\r' : ''
			const blocks = buffer
				.slice(0, buffer.length - heldCr.length)
				.replace(/\r\n?/g, '\n')
				.split('\n\n')
			buffer = done ? '' : (blocks.pop() ?? '') + heldCr
			for (const block of blocks) {
				const data = block
					.split('\n')
					.filter(line => line.startsWith('data:'))
					.map(line => line.slice(5).trim())
					.join('\n')
				if (!data || data === '[DONE]') continue
				const event: unknown = JSON.parse(data)
				const type = eventTypeSchema.safeParse(event).data?.type
				if (type && TERMINAL_EVENTS.has(type)) return event
			}
			if (done) return null
		}
	} finally {
		// Stop reading what follows the terminal event; a failure to cancel changes nothing.
		await reader.cancel().catch(() => undefined)
	}
}

/** The HTTP status OpenAI documents for each plan failure code. */
const PLAN_FAILURE_STATUS: Record<string, number> = {
	subscription_sharing_usage_limit_exceeded: 429,
	subscription_sharing_usage_unavailable: 503
}

/** The error body the AI SDK's OpenAI provider parses into an `APICallError`. */
const failureResponse = (failure: StreamFailure | null | undefined): Response => {
	const code = failure?.code ?? 'response_failed'
	return Response.json(
		{
			error: {
				message: failure?.message ?? 'The ChatGPT response failed.',
				type: 'chatgpt_plan',
				code,
				param: null
			}
		},
		{ status: PLAN_FAILURE_STATUS[code] ?? 502 }
	)
}

/**
 * Plan usage takes only streamed, unstored Responses requests (`stream: true`, `store: false`),
 * and it reports a spent allowance as a `response.failed` event inside a 200 stream. The AI SDK's
 * `generateText` sends neither field and does not read that event. So this fetch streams the
 * request and returns the terminal event as the JSON body a non-streaming call would get.
 */
const planFetch: typeof fetch = async (input, init) => {
	if (typeof init?.body !== 'string') return fetch(input, init)
	const res = await fetch(input, {
		...init,
		body: JSON.stringify({ ...JSON.parse(init.body), stream: true, store: false })
	})
	if (!(res.ok && res.body)) return res

	const terminal = terminalEventSchema.safeParse(await readTerminalEvent(res.body))
	if (!terminal.success) {
		return failureResponse({
			code: 'stream_incomplete',
			message: 'The ChatGPT response ended before it completed.'
		})
	}
	switch (terminal.data.type) {
		case 'response.completed':
		case 'response.incomplete':
			return Response.json(terminal.data.response)
		case 'response.failed':
			return failureResponse(terminal.data.response.error)
		case 'error':
			return failureResponse(terminal.data.error ?? terminal.data)
	}
}

export const chatgptPlanModel = ({ accessToken, model }: ChatGPTSession) =>
	createOpenAI({ apiKey: accessToken, fetch: planFetch })(model)

const apiErrorSchema = z.object({ error: z.object({ code: z.union([z.string(), z.number()]).nullish() }) })

/** Turn the plan's own failures into messages that say what to do next. */
export function chatgptPlanError(err: APICallError): Error {
	const code = apiErrorSchema.safeParse(err.data).data?.error.code
	if (code === 'subscription_sharing_usage_limit_exceeded') {
		return new TRPCError({
			code: 'TOO_MANY_REQUESTS',
			message: `Your ChatGPT plan has no usage left for Macromaxxing. Manage your usage at ${CHATGPT_USAGE_URL}`,
			cause: err
		})
	}
	// OpenAI documents this one as temporary: the grant is fine, so only a retry is needed.
	if (code === 'subscription_sharing_usage_unavailable') {
		return new TRPCError({
			code: 'SERVICE_UNAVAILABLE',
			message: 'ChatGPT plan usage is not available right now. Try again in a few minutes.',
			cause: err
		})
	}
	if (err.statusCode === 401) {
		return new TRPCError({
			code: 'PRECONDITION_FAILED',
			message: 'ChatGPT did not accept the connection. Connect it again in Settings.',
			cause: err
		})
	}
	return err
}
