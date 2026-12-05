import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js'

/** What `/api/mcp` reports as `serverInfo`. The Server Card repeats it, so both read this one value. */
export const MCP_SERVER_INFO = { name: 'macromaxxing', version: '1.0.0' }

// CORS and caching from the Server Card discovery doc. Both documents are public and read-only.
const DISCOVERY_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET',
	'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
	'Access-Control-Expose-Headers': 'ETag',
	'Cache-Control': 'public, max-age=3600'
}

async function discoveryResponse(request: Request, contentType: string, document: object): Promise<Response> {
	const body = JSON.stringify(document)
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
	const etag = `"${Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')}"`
	const headers = { ...DISCOVERY_HEADERS, ETag: etag }
	// Weak comparison, as If-None-Match requires: Cloudflare weakens the ETag when it compresses the body.
	const cached = request.headers
		.get('If-None-Match')
		?.split(',')
		.some(tag => tag.trim().replace(/^W\//, '') === etag)
	if (cached) return new Response(null, { status: 304, headers })
	return new Response(body, { headers: { ...headers, 'Content-Type': contentType } })
}

/** `GET /api/mcp/server-card`. Served beside `/api/mcp` so it never reaches the MCP auth check. */
export const serverCard = ({ request }: { request: Request }) =>
	discoveryResponse(request, 'application/mcp-server-card+json', {
		$schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
		name: `com.macromaxxing/${MCP_SERVER_INFO.name}`,
		version: MCP_SERVER_INFO.version,
		title: 'Macromaxxing',
		description: 'Track recipe macros per portion, plan meals, and log strength training workouts.',
		websiteUrl: new URL('/', request.url).toString(),
		remotes: [
			{
				type: 'streamable-http',
				url: new URL('/api/mcp', request.url).toString(),
				supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS
			}
		]
	})

/** `GET /.well-known/ai-catalog.json`: points domain-level discovery at the Server Card. */
export const aiCatalog = ({ request }: { request: Request }) =>
	discoveryResponse(request, 'application/ai-catalog+json', {
		// The AI Catalog spec is a v1.0 release candidate, and it tells implementations to send 0.9.
		specVersion: '0.9',
		host: { displayName: 'Macromaxxing' },
		entries: [
			{
				identifier: `urn:air:macromaxxing.com:mcp:${MCP_SERVER_INFO.name}`,
				type: 'application/mcp-server-card+json',
				url: new URL('/api/mcp/server-card', request.url).toString()
			}
		]
	})

/** CORS preflight for both documents: a browser preflights the `If-None-Match` revalidation. */
export const discoveryPreflight = () => new Response(null, { status: 204, headers: DISCOVERY_HEADERS })
