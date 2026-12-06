import { beforeAll, describe, expect, it } from 'vitest'
import { type IdTokenExpectations, type Jwk, verifyIdToken } from './oidc'

// The ChatGPT connect keys a plan grant on this verification. A token that passes here when it
// should not lets a forged or replayed sign-in attach someone else's ChatGPT plan to an account.

const ISSUER = 'https://auth.openai.com'
const CLIENT_ID = 'oaiapp_test'
const NONCE = 'nonce-123'
const NOW = Date.UTC(2026, 11, 5, 12)
const seconds = (ms: number) => Math.floor(ms / 1000)

let signingKey: CryptoKey
let jwk: Jwk

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url')
const encode = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)))

async function sign(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid: 'k1' }) {
	const unsigned = `${encode(header)}.${encode(claims)}`
	const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signingKey, new TextEncoder().encode(unsigned))
	return `${unsigned}.${base64url(new Uint8Array(signature))}`
}

const validClaims = {
	iss: ISSUER,
	aud: CLIENT_ID,
	sub: 'user-abc',
	exp: seconds(NOW) + 600,
	iat: seconds(NOW) - 5,
	nonce: NONCE,
	email: 'lifter@example.com',
	email_verified: true
}

const expectations = (): IdTokenExpectations => ({
	keys: [jwk],
	issuer: ISSUER,
	clientId: CLIENT_ID,
	nonce: NONCE,
	now: NOW
})

beforeAll(async () => {
	const pair = await crypto.subtle.generateKey(
		{ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
		true,
		['sign', 'verify']
	)
	if (!('privateKey' in pair)) throw new Error('Expected an RSA key pair')
	signingKey = pair.privateKey
	const exported = await crypto.subtle.exportKey('jwk', pair.publicKey)
	if (exported instanceof ArrayBuffer) throw new Error('Expected a JWK export')
	jwk = { kty: 'RSA', kid: 'k1', n: exported.n, e: exported.e }
})

describe('verifyIdToken', () => {
	it('returns the subject and verified email of a token the issuer signed for this client and nonce', async () => {
		await expect(verifyIdToken(await sign(validClaims), expectations())).resolves.toEqual({
			sub: 'user-abc',
			email: 'lifter@example.com'
		})
	})

	it('drops an email the issuer did not mark verified', async () => {
		const token = await sign({ ...validClaims, email_verified: false })
		await expect(verifyIdToken(token, expectations())).resolves.toEqual({ sub: 'user-abc', email: null })
	})

	it.each([
		['another nonce', { nonce: 'replayed' }],
		['another client', { aud: 'oaiapp_someone_else' }],
		['another issuer', { iss: 'https://evil.example' }],
		['an expired token', { exp: seconds(NOW) - 60 }]
	])('rejects %s', async (_, override) => {
		await expect(verifyIdToken(await sign({ ...validClaims, ...override }), expectations())).rejects.toThrow()
	})

	it('rejects a token whose payload was changed after signing', async () => {
		const [header, , signature] = (await sign(validClaims)).split('.')
		const forged = `${header}.${encode({ ...validClaims, sub: 'victim' })}.${signature}`
		await expect(verifyIdToken(forged, expectations())).rejects.toThrow('signature')
	})

	it('rejects an unsigned token', async () => {
		const unsigned = `${encode({ alg: 'none' })}.${encode(validClaims)}.`
		await expect(verifyIdToken(unsigned, expectations())).rejects.toThrow('RS256')
	})
})
