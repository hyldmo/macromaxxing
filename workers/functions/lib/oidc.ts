import { z } from 'zod'

/** Clock skew allowed on `exp`/`iat`, from the Sign in with ChatGPT guide. */
const CLOCK_SKEW_MS = 5_000

const base64url = (bytes: Uint8Array): string =>
	btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '')

const fromBase64url = (value: string): Uint8Array<ArrayBuffer> => {
	const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
	return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), c => c.charCodeAt(0))
}

/** 256 bits of randomness, URL-safe: a PKCE verifier, `state` or `nonce`. */
export const randomToken = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)))

/** The S256 PKCE challenge for a verifier. */
export const pkceChallenge = async (verifier: string): Promise<string> =>
	base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))

export const jwkSchema = z.object({
	kty: z.string(),
	kid: z.string().optional(),
	n: z.string().optional(),
	e: z.string().optional()
})
export type Jwk = z.infer<typeof jwkSchema>
export const jwksSchema = z.object({ keys: z.array(jwkSchema) })

const headerSchema = z.object({ alg: z.string(), kid: z.string().optional() })

const claimsSchema = z.object({
	iss: z.string(),
	aud: z.union([z.string(), z.array(z.string())]),
	sub: z.string().min(1),
	exp: z.number(),
	iat: z.number(),
	nonce: z.string().optional(),
	email: z.string().optional(),
	email_verified: z.boolean().optional()
})

export interface IdTokenClaims {
	sub: string
	/** Set only when the issuer marked it verified. */
	email: string | null
}

export interface IdTokenExpectations {
	keys: Jwk[]
	issuer: string
	clientId: string
	nonce: string
	now: number
}

/**
 * Verify an RS256 OIDC ID token: signature against the issuer's JWKS, then `iss`, `aud`, `exp`,
 * `iat` and `nonce`. Throws on any mismatch; the account is keyed on `sub`, never on email.
 */
export async function verifyIdToken(idToken: string, expected: IdTokenExpectations): Promise<IdTokenClaims> {
	const parts = idToken.split('.')
	if (parts.length !== 3) throw new Error('ID token is not a JWT')
	const [encodedHeader, encodedPayload, encodedSignature] = parts

	const header = headerSchema.parse(JSON.parse(new TextDecoder().decode(fromBase64url(encodedHeader))))
	if (header.alg !== 'RS256') throw new Error(`ID token uses ${header.alg}, expected RS256`)

	const rsaKeys = expected.keys.filter(k => k.kty === 'RSA' && k.n && k.e)
	const jwk = header.kid ? rsaKeys.find(k => k.kid === header.kid) : rsaKeys.length === 1 ? rsaKeys[0] : undefined
	if (!jwk) throw new Error('ID token signing key is not in the JWKS')

	const key = await crypto.subtle.importKey(
		'jwk',
		{ kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
		{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
		false,
		['verify']
	)
	const signed = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
	const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64url(encodedSignature), signed)
	if (!valid) throw new Error('ID token signature does not verify')

	const claims = claimsSchema.parse(JSON.parse(new TextDecoder().decode(fromBase64url(encodedPayload))))
	const audiences = typeof claims.aud === 'string' ? [claims.aud] : claims.aud
	if (claims.iss !== expected.issuer) throw new Error('ID token issuer does not match')
	if (!audiences.includes(expected.clientId)) throw new Error('ID token audience does not match')
	if (claims.exp * 1000 < expected.now - CLOCK_SKEW_MS) throw new Error('ID token has expired')
	if (claims.iat * 1000 > expected.now + CLOCK_SKEW_MS) throw new Error('ID token is issued in the future')
	if (claims.nonce !== expected.nonce) throw new Error('ID token nonce does not match')

	return {
		sub: claims.sub,
		email: claims.email && claims.email_verified === true ? claims.email : null
	}
}
