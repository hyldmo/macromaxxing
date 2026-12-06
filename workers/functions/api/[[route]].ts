import { clerkMiddleware } from '@clerk/hono'
import { trpcServer } from '@hono/trpc-server'
import { recipes, type TypeIDString } from '@macromaxxing/db'
import { eq } from 'drizzle-orm'
import type { ExecutionContext as HonoExecutionContext } from 'hono'
import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { cors } from 'hono/cors'
import { authenticateRequest } from '../lib/auth'
import {
	beginChatGPTAuthorization,
	CHATGPT_TRANSACTION_COOKIE,
	CHATGPT_TRANSACTION_TTL_SECONDS,
	chatgptClient,
	completeChatGPTAuthorization,
	recordChatGPTCallback
} from '../lib/chatgpt'
import { createDb } from '../lib/db'
import { handleMcpRequest } from '../lib/mcp'
import { authenticateByToken } from '../lib/mcp-auth'
import { authenticateClerkOAuth } from '../lib/mcp-auth-clerk'
import { MCP_OAUTH_SCOPES } from '../lib/mcp-oauth'
import { appRouter } from '../lib/router'

const MCP_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource/api/mcp'

type HonoEnv = { Bindings: Cloudflare.Env }

const app = new Hono<HonoEnv>()

app.use('*', cors())
app.use('*', clerkMiddleware())

// ─── Image Upload/Delete (raw Hono routes, tRPC doesn't support multipart) ───

app.post('/api/recipes/:id/image', async c => {
	const db = createDb(c.env.DB)
	const isDev = c.req.header('CF-Connecting-IP') === '127.0.0.1'
	const user = await authenticateRequest(c, db, isDev).catch(() => null)
	if (!user) return c.json({ error: 'Unauthorized' }, 401)

	const recipeId = c.req.param('id') as TypeIDString<'rcp'>
	const recipe = await db.query.recipes.findFirst({
		where: { id: recipeId, userId: user.id }
	})
	if (!recipe) return c.json({ error: 'Not found' }, 404)

	const formData = await c.req.formData()
	const file = formData.get('image') as File | null
	if (!file) return c.json({ error: 'No image provided' }, 400)
	if (file.size > 5 * 1024 * 1024) return c.json({ error: 'File too large (max 5MB)' }, 400)
	if (!file.type.startsWith('image/')) return c.json({ error: 'Invalid file type' }, 400)

	// Only delete keys this recipe owns (prefixed by its own id) — recipe.update
	// accepts any rcp_* string as image, so a crafted value must not be able to
	// delete another recipe's object
	if (recipe.image?.startsWith(recipeId)) {
		await c.env.IMAGES.delete(`recipes/${recipe.image}`)
	}

	// Timestamped key: replacing an image must change its URL — R2 serves
	// Last-Modified without Cache-Control, so browsers heuristically cache a
	// stable URL for ~10% of the object's age with no revalidation
	const image: TypeIDString<'rcp'> = `${recipeId}-${Date.now()}`
	await c.env.IMAGES.put(`recipes/${image}`, file.stream(), {
		httpMetadata: { contentType: file.type }
	})

	await db.update(recipes).set({ image, updatedAt: Date.now() }).where(eq(recipes.id, recipeId))

	return c.json({ image })
})

app.delete('/api/recipes/:id/image', async c => {
	const db = createDb(c.env.DB)
	const isDev = c.req.header('CF-Connecting-IP') === '127.0.0.1'
	const user = await authenticateRequest(c, db, isDev).catch(() => null)
	if (!user) return c.json({ error: 'Unauthorized' }, 401)

	const recipeId = c.req.param('id') as TypeIDString<'rcp'>
	const recipe = await db.query.recipes.findFirst({
		where: { id: recipeId, userId: user.id }
	})
	if (!recipe) return c.json({ error: 'Not found' }, 404)

	// Delete R2 object if image was an upload — only keys this recipe owns
	if (recipe.image?.startsWith(recipeId)) {
		await c.env.IMAGES.delete(`recipes/${recipe.image}`)
	}

	await db.update(recipes).set({ image: null, updatedAt: Date.now() }).where(eq(recipes.id, recipeId))

	return c.json({ ok: true })
})

// ─── Sign in with ChatGPT, plan usage (OAuth round trip; tRPC can't redirect or set cookies) ───
//
// connect (app fetch) → auth.openai.com → callback (records the result) → /settings?chatgpt=finish
// → complete (app fetch). Only the two app fetches carry a trustworthy Clerk session, so the grant
// is stored by `complete`, for the user who is signed in then and started the connect.

const CHATGPT_COOKIE_PATH = '/api/chatgpt'

const transactionCookie = (requestUrl: string): Parameters<typeof setCookie>[3] => ({
	path: CHATGPT_COOKIE_PATH,
	httpOnly: true,
	secure: new URL(requestUrl).protocol === 'https:',
	// Lax, so it rides along on the top-level redirect back from auth.openai.com.
	sameSite: 'Lax',
	maxAge: CHATGPT_TRANSACTION_TTL_SECONDS
})

app.post('/api/chatgpt/connect', async c => {
	c.header('Cache-Control', 'no-store')
	const client = chatgptClient(c.env)
	if (!client) return c.json({ error: 'Sign in with ChatGPT is not configured' }, 404)

	const db = createDb(c.env.DB)
	const isDev = c.req.header('CF-Connecting-IP') === '127.0.0.1'
	const user = await authenticateRequest(c, db, isDev).catch(() => null)
	if (!user) return c.json({ error: 'Unauthorized' }, 401)

	const { url, transaction } = await beginChatGPTAuthorization(client, {
		userId: user.id,
		redirectUri: new URL(`${CHATGPT_COOKIE_PATH}/callback`, c.req.url).toString(),
		secret: c.env.ENCRYPTION_SECRET
	})
	setCookie(c, CHATGPT_TRANSACTION_COOKIE, transaction, transactionCookie(c.req.url))
	return c.json({ url })
})

app.get('/api/chatgpt/callback', async c => {
	c.header('Cache-Control', 'no-store')
	const recorded = await recordChatGPTCallback(
		getCookie(c, CHATGPT_TRANSACTION_COOKIE),
		c.req.query(),
		c.env.ENCRYPTION_SECRET
	)
	if (recorded) setCookie(c, CHATGPT_TRANSACTION_COOKIE, recorded, transactionCookie(c.req.url))
	return c.redirect('/settings?chatgpt=finish')
})

app.post('/api/chatgpt/complete', async c => {
	c.header('Cache-Control', 'no-store')
	const client = chatgptClient(c.env)
	if (!client) return c.json({ error: 'Sign in with ChatGPT is not configured' }, 404)

	const db = createDb(c.env.DB)
	const isDev = c.req.header('CF-Connecting-IP') === '127.0.0.1'
	const user = await authenticateRequest(c, db, isDev).catch(() => null)
	if (!user) return c.json({ error: 'Unauthorized' }, 401)

	const transaction = getCookie(c, CHATGPT_TRANSACTION_COOKIE)
	deleteCookie(c, CHATGPT_TRANSACTION_COOKIE, { path: CHATGPT_COOKIE_PATH })
	const result = await completeChatGPTAuthorization({
		db,
		client,
		secret: c.env.ENCRYPTION_SECRET,
		userId: user.id,
		transaction
	})
	return c.json({ result })
})

// MCP endpoint - route-level CORS with MCP-specific headers
// OAuth discovery for MCP lives in separate Pages Functions at
// functions/.well-known/ because CF Pages only routes paths that match
// filesystem-based Function files — Hono routes under /api/[[route]].ts
// never receive /.well-known/* requests (they fall through to the SPA).
app.use(
	'/api/mcp',
	cors({
		origin: '*',
		allowMethods: ['GET', 'POST', 'OPTIONS'],
		allowHeaders: ['Content-Type', 'mcp-session-id', 'mcp-protocol-version', 'Authorization'],
		exposeHeaders: ['mcp-session-id', 'mcp-protocol-version', 'WWW-Authenticate']
	})
)

app.all('/api/mcp', async c => {
	// Stateless server: no session → no server-initiated SSE stream to serve.
	// GET would otherwise open a ReadableStream that never writes, which trips
	// Cloudflare's hang detector and aborts the request. Spec-compliant clients
	// fall back to POST-only JSON-RPC when the server answers 405 here.
	if (c.req.method === 'GET' || c.req.method === 'DELETE') {
		return c.json(
			{ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server)' }, id: null },
			405,
			{ Allow: 'POST' }
		)
	}

	const db = createDb(c.env.DB)
	const authHeader = c.req.header('Authorization') ?? null

	// Try Clerk OAuth bearer first (custom connectors via remote MCP), then
	// fall back to personal access tokens (Claude Code CLI etc).
	const user = (await authenticateClerkOAuth(c, db).catch(() => null)) ?? (await authenticateByToken(db, authHeader))

	if (!user) {
		const metadataUrl = new URL(MCP_RESOURCE_METADATA_PATH, c.req.url).toString()
		return new Response(JSON.stringify({ error: 'Unauthorized. Provide a valid bearer token.' }), {
			status: 401,
			headers: {
				'Content-Type': 'application/json',
				'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}", scope="${MCP_OAUTH_SCOPES.join(' ')}"`
			}
		})
	}
	return handleMcpRequest(c.req.raw, db, user, c.env)
})

app.use(
	'/api/trpc/*',
	trpcServer({
		router: appRouter,
		createContext: async (_opts, c) => {
			const env = c.env
			const db = createDb(env.DB)

			// Check if running in local dev (wrangler sets CF-Connecting-IP to 127.0.0.1 in dev).
			// Must NOT treat missing header as dev — Cloudflare always sets it for external
			// requests, and a missing header fallback would enable X-Dev-User-Email auth bypass.
			const isDev = c.req.header('CF-Connecting-IP') === '127.0.0.1'

			let user = null
			try {
				user = await authenticateRequest(c, db, isDev)
			} catch {
				// User remains null, protectedProcedure will throw
			}

			return { db, user, env }
		}
	})
)

export const onRequest: PagesFunction<Env> = async ctx => {
	const executionContext: HonoExecutionContext = {
		...ctx,
		props: {}
	}
	return app.fetch(ctx.request, ctx.env, executionContext)
}
