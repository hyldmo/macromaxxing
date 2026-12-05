import { Validator } from '@cfworker/json-schema'
import { describe, expect, it } from 'vitest'
import { aiCatalog, serverCard } from './mcp-server-card'
// schema.json from modelcontextprotocol/experimental-ext-server-card@28db12c9b4a379489d46e49bf1bd4a991f05c9b7
import schema from './mcp-server-card.schema.json'

const CARD_URL = 'https://macromaxxing.com/api/mcp/server-card'

describe('MCP Server Card discovery', () => {
	it('the AI Catalog points at a Server Card that validates against the extension schema', async () => {
		const catalogResponse = await aiCatalog({
			request: new Request('https://macromaxxing.com/.well-known/ai-catalog.json')
		})
		expect(catalogResponse.headers.get('Content-Type')).toBe('application/ai-catalog+json')
		expect(await catalogResponse.json()).toMatchObject({
			entries: [
				{
					identifier: 'urn:air:macromaxxing.com:mcp:macromaxxing',
					type: 'application/mcp-server-card+json',
					url: CARD_URL
				}
			]
		})

		const cardResponse = await serverCard({ request: new Request(CARD_URL) })
		expect(cardResponse.headers.get('Content-Type')).toBe('application/mcp-server-card+json')
		expect(cardResponse.headers.get('Access-Control-Allow-Origin')).toBe('*')
		const card = await cardResponse.json()
		const validator = new Validator({ ...schema, $ref: '#/$defs/ServerCard' }, '2020-12', false)
		expect(validator.validate(card).errors).toEqual([])
		expect(card).toMatchObject({ remotes: [{ type: 'streamable-http', url: 'https://macromaxxing.com/api/mcp' }] })
	})
})
