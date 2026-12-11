/**
 * Generate listing/annotation-justifications.json from the live MCP tool registry.
 *
 * OpenAI plugin review requires a justification for the readOnlyHint,
 * destructiveHint and openWorldHint values advertised by every tool (see
 * listing/README.md). The server values come from extractMcpTools() — the same
 * derivation the MCP endpoint publishes, so this file cannot drift from what a
 * tool scan reports unless someone forgets to rerun it. listing.test.ts checks
 * the committed copy against the registry and fails when they disagree.
 *
 * Run with vite-node (plain node --experimental-transform-types cannot resolve
 * the workers workspace's extensionless imports):
 *   ./node_modules/.bin/vite-node workers/functions/lib/generate-listing-annotations.ts
 */
import { writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractMcpTools } from './mcp-tools'
import { appRouter } from './router'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const out = join(root, 'listing/annotation-justifications.json')

function justificationFor(tool: ReturnType<typeof extractMcpTools>[number]): string {
	const { readOnlyHint, destructiveHint, openWorldHint, idempotentHint } = tool.annotations
	const parts: string[] = []
	if (readOnlyHint) {
		parts.push('read-only: fetches or computes data for the signed-in account and changes no state')
	} else if (destructiveHint) {
		parts.push('writes and permanently deletes the owned record it names, so hosts should confirm before calling')
	} else if (idempotentHint === false) {
		parts.push('writes new owned records, so a retry can create a duplicate')
	} else {
		parts.push('mutation on the signed-in account (does not delete)')
	}
	parts.push(
		openWorldHint
			? 'open-world: calls USDA, an AI provider, or fetches a caller-supplied URL'
			: 'closed-world: operates only on the bounded Macromaxxing account data'
	)
	if (idempotentHint === true) parts.push('safe to retry with the same arguments')
	return `${parts.join('; ')}.`
}

const tools = extractMcpTools(appRouter)
	.map(tool => ({
		name: tool.name,
		title: tool.annotations.title,
		readOnlyHint: tool.annotations.readOnlyHint,
		destructiveHint: tool.annotations.destructiveHint,
		openWorldHint: tool.annotations.openWorldHint,
		...(tool.annotations.idempotentHint === undefined ? {} : { idempotentHint: tool.annotations.idempotentHint }),
		justification: justificationFor(tool)
	}))
	.sort((a, b) => a.name.localeCompare(b.name))

writeFileSync(
	out,
	`${JSON.stringify(
		{
			generatedFrom: 'workers/functions/lib/mcp-tools.ts extractMcpTools(appRouter) + deriveAnnotations',
			generator: 'workers/functions/lib/generate-listing-annotations.ts',
			tools
		},
		null,
		'\t'
	)}\n`
)
