import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MCP_OAUTH_SCOPES } from './mcp-oauth'
import { extractMcpTools } from './mcp-tools'
import { appRouter } from './router'

const listingRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../listing')
const packageRoot = join(listingRoot, 'openai')

function readJson(path: string) {
	return JSON.parse(readFileSync(path, 'utf8')) as any
}

const plugin = readJson(join(packageRoot, 'plugin.json'))
const mcp = readJson(join(packageRoot, 'mcp.json'))
const iface = plugin.extensions['com.openai'].interface
const review = plugin.extensions['com.openai'].review

function contrast(hex: string, against: string): number {
	const luminance = (value: string) => {
		const channels = [0, 2, 4].map(i => {
			const c = Number.parseInt(value.slice(i, i + 2), 16) / 255
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
		})
		return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
	}
	const [lighter, darker] = [luminance(hex.slice(1)), luminance(against.slice(1))].sort((a, b) => b - a)
	return (lighter + 0.05) / (darker + 0.05)
}

describe('listing package (listing/openai)', () => {
	it('plugin manifest meets the final submission limits', () => {
		expect(plugin.name).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
		expect(plugin.name.length).toBeLessThanOrEqual(64)
		expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/)
		expect(plugin.description.length).toBeLessThanOrEqual(1024)
		expect(iface.displayName.length).toBeLessThanOrEqual(30)
		expect(iface.shortDescription.length).toBeLessThanOrEqual(30)
		expect(iface.shortDescription).not.toContain('\n')
		expect(iface.longDescription.length).toBeLessThanOrEqual(4000)
		expect(iface.developerName.length).toBeLessThanOrEqual(80)
		expect([
			'Productivity',
			'Creativity',
			'Developer Tools',
			'Business & Operations',
			'Data & Analytics',
			'Communication',
			'Education & Research',
			'Security',
			'Finance',
			'Healthcare',
			'Travel',
			'Entertainment',
			'Other'
		]).toContain(iface.category)
		expect(iface.capabilities.length).toBeLessThanOrEqual(20)
		for (const capability of iface.capabilities) {
			expect(capability.length).toBeLessThanOrEqual(120)
		}
		expect(iface.defaultPrompt.length).toBeLessThanOrEqual(3)
		expect(new Set(iface.defaultPrompt).size).toBe(iface.defaultPrompt.length)
		for (const prompt of iface.defaultPrompt) {
			expect(prompt.length).toBeLessThanOrEqual(128)
			expect(prompt).not.toContain('@')
			expect(prompt).not.toContain('\n')
		}
		for (const url of [iface.websiteURL, iface.supportURL, iface.privacyPolicyURL, iface.termsOfServiceURL]) {
			expect(url.startsWith('https://')).toBe(true)
			expect(url.length).toBeLessThanOrEqual(1024)
		}
		expect(contrast(iface.brandColor, '#FFFFFF')).toBeGreaterThanOrEqual(2)
		expect(contrast(iface.brandColorDark, '#212121')).toBeGreaterThanOrEqual(2)
	})

	it('referenced assets and the onboarding skill exist inside the package', () => {
		for (const rel of [iface.composerIcon, iface.logo, plugin.extensions['com.openai'].onboardingSkill]) {
			expect(rel.startsWith('./')).toBe(true)
			expect(existsSync(join(packageRoot, rel))).toBe(true)
		}
		const skill = readFileSync(join(packageRoot, plugin.extensions['com.openai'].onboardingSkill), 'utf8')
		expect(skill).toMatch(/^---\nname: get-started\ndescription: .+\n---/)
	})

	it('icons are square PNGs of at least 48x48', () => {
		for (const rel of [iface.composerIcon, iface.logo]) {
			const header = readFileSync(join(packageRoot, rel)).subarray(0, 24)
			const width = header.readUInt32BE(16)
			const height = header.readUInt32BE(20)
			expect(width).toBe(height)
			expect(width).toBeGreaterThanOrEqual(48)
			expect(width).toBeLessThanOrEqual(4096)
		}
	})

	it('mcp.json declares the production OAuth+DCR server', () => {
		const servers = Object.values(mcp.mcpServers) as any[]
		expect(servers).toHaveLength(1)
		const auth = servers[0].extensions['com.openai'].auth
		expect(servers[0].url).toBe('https://macromaxxing.com/api/mcp')
		expect(servers[0].type).toBe('streamable-http')
		expect(auth.type).toBe('oauth')
		expect(auth.client.mode).toBe('dcr')
		for (const url of [auth.authorizationUrl, auth.tokenUrl, auth.registrationUrl]) {
			expect(url.startsWith('https://')).toBe(true)
		}
		expect(auth.baseScopes).toEqual(MCP_OAUTH_SCOPES)
	})

	it('review cases are exactly five positive and three negative, naming real tools', () => {
		const toolNames = new Set(extractMcpTools(appRouter).map(t => t.name))
		expect(review.test_cases.positive).toHaveLength(5)
		expect(review.test_cases.negative).toHaveLength(3)
		for (const testCase of review.test_cases.positive) {
			expect(testCase.description.trim()).not.toBe('')
			expect(testCase.prompt.trim()).not.toBe('')
			expect(testCase.expected_behavior.trim()).not.toBe('')
			for (const name of testCase.tools_triggered.split(',').map((s: string) => s.trim())) {
				expect(toolNames.has(name), `${name} in ${testCase.description}`).toBe(true)
			}
		}
		for (const testCase of review.test_cases.negative) {
			expect(testCase.description.trim()).not.toBe('')
			expect(testCase.prompt.trim()).not.toBe('')
		}
	})
})

describe('annotation justifications', () => {
	it('match the current tool registry', () => {
		const file = readJson(join(listingRoot, 'annotation-justifications.json'))
		const registry = extractMcpTools(appRouter)
		expect(file.tools.map((t: any) => t.name).sort()).toEqual(registry.map(t => t.name).sort())
		const byName = new Map(file.tools.map((t: any) => [t.name, t]))
		for (const tool of registry) {
			const entry: any = byName.get(tool.name)
			expect(entry, tool.name).toBeDefined()
			expect(entry.readOnlyHint).toBe(tool.annotations.readOnlyHint)
			expect(entry.destructiveHint).toBe(tool.annotations.destructiveHint)
			expect(entry.openWorldHint).toBe(tool.annotations.openWorldHint)
			expect(entry.justification.trim()).not.toBe('')
		}
	})
})
