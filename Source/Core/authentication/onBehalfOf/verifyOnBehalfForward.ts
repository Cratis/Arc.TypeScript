// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../identity/Principal.js';
import { principalFromClient, type ClientPrincipal } from '../clientPrincipal.js';
import { decodeForwardedHeaderValue } from '../forwardedIdentity/forwardedHeaderValue.js';
import { readClientPrincipal } from '../readClientPrincipal.js';
import { InvalidOnBehalfOfConfiguration } from './InvalidOnBehalfOfConfiguration.js';
import { OnBehalfOfHeaders } from './OnBehalfOfHeaders.js';
import type { OnBehalfOfOptions } from './OnBehalfOfOptions.js';
import { OnBehalfOfReplayCache } from './OnBehalfOfReplayCache.js';

/** Why an on-behalf forward was refused: a fixed code, never a header value or a key. */
export type OnBehalfOfFailure = 'not-enabled' | 'misconfigured' | 'repeated-header' | 'missing-actor' | 'missing-assertion' |
    'malformed-assertion' | 'unsupported-algorithm' | 'unknown-signing-key' | 'invalid-signature' | 'invalid-issuer' | 'invalid-audience' |
    'missing-lifetime' | 'not-yet-valid' | 'expired' | 'lifetime-too-long' | 'wrong-purpose' | 'service-mismatch' | 'missing-token-id' |
    'principal-mismatch' | 'actor-mismatch' | 'tenant-mismatch' | 'method-mismatch' | 'target-mismatch' | 'invalid-actor' |
    'actor-is-represented-user' | 'replayed';

/** An on-behalf forward as the request carries it. */
export interface OnBehalfOfForward {
    /** The exact `x-ms-client-principal` value of the represented user. */
    readonly principal: string;
    /** The exact `x-ms-client-principal-id` value. */
    readonly principalId: string;
    /** The represented user, read from `principal`. */
    readonly represented: ClientPrincipal;
    /** The exact `x-cratis-on-behalf-actor` value. */
    readonly actor: string | null;
    /** The exact `x-cratis-on-behalf-assertion` value. */
    readonly assertion: string | null;
    /** The value of the tenant header the host reads, when the request carries it. */
    readonly tenant: string | null;
    /** The HTTP method of the request. */
    readonly method: string;
    /** The path the application received, percent-encoded as sent, without scheme, host or query. */
    readonly path: string;
}

/** An accepted on-behalf forward: the actor, and the last second (Unix) the assertion is valid in. */
export interface AcceptedOnBehalfOfForward {
    readonly actor: Principal;
    readonly validUntil: number;
}

/** The purpose AuthProxy signs a forwarded request's assertion with. */
export const onBehalfOfForwardPurpose = 'on-behalf-forward';
/** The longest lifetime an assertion may have, in seconds. */
const maximumLifetime = 5 * 60;
const minimumKeySize = 2048;

/** Verifies on-behalf forwards against a configuration, as Arc on .NET does. */
export interface OnBehalfOfVerifier {
    verify(forward: OnBehalfOfForward, now: number): Promise<AcceptedOnBehalfOfForward | { readonly failure: OnBehalfOfFailure }>;
}

interface VerifiedAssertion {
    readonly subject: string;
    readonly actorSubject: string;
    readonly principalHash: string;
    readonly actorHash: string;
    readonly tokenId: string;
    readonly expires: number;
    readonly tenant?: string;
    readonly method?: string;
    readonly target?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const base64Url = /^[A-Za-z0-9_-]+$/;

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> | undefined {
    if (!value.length || value.length % 4 === 1 || !base64Url.test(value)) return undefined;
    try { return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0)); }
    catch { return undefined; }
}

function encodeBase64Url(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function sha256Of(value: string): Promise<string> {
    return encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

function fixedTimeEquals(left: string, right: string): boolean {
    const a = new TextEncoder().encode(left);
    const b = new TextEncoder().encode(right);
    let difference = a.length ^ b.length;
    for (let index = 0; index < Math.max(a.length, b.length); index++) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
    return difference === 0;
}

function parseJson(bytes: Uint8Array): Record<string, unknown> | undefined {
    try {
        const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        return isRecord(parsed) ? parsed : undefined;
    } catch { return undefined; }
}

const stringClaim = (claims: Record<string, unknown>, name: string): string | undefined =>
    typeof claims[name] === 'string' ? claims[name] : undefined;
const timeClaim = (claims: Record<string, unknown>, name: string): number | undefined => {
    const value = claims[name];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
};
const hasAudience = (claims: Record<string, unknown>, audience: string): boolean => {
    const value = claims.aud;
    return typeof value === 'string' ? value === audience : Array.isArray(value) && value.some(item => item === audience);
};

/**
 * Normalize a request path for comparison: percent-decode it, except `%2F`, which stays encoded so `/a%2Fb` and `/a/b`
 * remain different paths, and read the result as UTF-8. Undefined when it is not valid UTF-8.
 */
export function normalizeOnBehalfOfPath(path: string): string | undefined {
    const octets: number[] = [];
    const encoder = new TextEncoder();
    for (let index = 0; index < path.length; index++) {
        const character = path[index]!;
        if (character === '%' && /^[0-9a-fA-F]{2}$/.test(path.slice(index + 1, index + 3))) {
            const octet = parseInt(path.slice(index + 1, index + 3), 16);
            if (octet === 0x2f) octets.push(...encoder.encode('%2F'));
            else octets.push(octet);
            index += 2;
        } else {
            const code = path.codePointAt(index)!;
            const text = String.fromCodePoint(code);
            octets.push(...encoder.encode(text));
            index += text.length - 1;
        }
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(octets)); }
    catch { return undefined; }
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> | undefined {
    const match = /^-----BEGIN PUBLIC KEY-----([A-Za-z0-9+/=\s]+)-----END PUBLIC KEY-----$/.exec(pem.trim());
    if (!match) return undefined;
    try { return Uint8Array.from(atob(match[1]!.replace(/\s+/g, '')), c => c.charCodeAt(0)); }
    catch { return undefined; }
}

async function importKey(keyId: string, der: Uint8Array<ArrayBuffer>): Promise<CryptoKey | string> {
    try {
        const key = await crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
        const size = (key.algorithm as RsaHashedKeyAlgorithm).modulusLength;
        return size >= minimumKeySize ? key : `the signing key '${keyId}' is shorter than ${minimumKeySize} bits`;
    } catch { return `the signing key '${keyId}' is not an RSA public key in PEM form`; }
}

/**
 * Prepare the verification of on-behalf forwards, the way Arc on .NET verifies them. Disabled options verify nothing: every
 * on-behalf forward is refused as not enabled.
 * @param options - The on-behalf options.
 * @param replays - Where accepted assertions are remembered; the process's shared cache by default.
 * @param report - Receives a description of a signing key that cannot be used, found when the keys are imported.
 * @throws {@link InvalidOnBehalfOfConfiguration} when enabled options lack an issuer, an audience or a key, repeat a key
 * identifier, or configure a key that is private or not a PEM public key.
 */
export function onBehalfOfVerifier(options: OnBehalfOfOptions | undefined, replays: OnBehalfOfReplayCache = OnBehalfOfReplayCache.shared,
    report?: (problem: string) => void): OnBehalfOfVerifier {
    if (options?.enabled !== true) return { verify: () => Promise.resolve({ failure: 'not-enabled' }) };
    const { issuer, audience } = options;
    if (typeof issuer !== 'string' || !issuer.trim() || typeof audience !== 'string' || !audience.trim())
        throw new InvalidOnBehalfOfConfiguration('an issuer and an audience are required');
    const configured = options.signingKeys ?? [];
    if (!Array.isArray(configured) || configured.length === 0) throw new InvalidOnBehalfOfConfiguration('at least one signing key is required');
    const clockSkew = options.clockSkewSeconds ?? 30;
    if (!Number.isSafeInteger(clockSkew) || clockSkew < 0 || clockSkew > 300)
        throw new InvalidOnBehalfOfConfiguration('the clock skew must be 0 to 300 seconds');
    const keys = new Map<string, Promise<CryptoKey | string>>();
    for (const key of configured) {
        if (typeof key?.keyId !== 'string' || !key.keyId.trim()) throw new InvalidOnBehalfOfConfiguration('every signing key needs a key identifier');
        if (keys.has(key.keyId)) throw new InvalidOnBehalfOfConfiguration(`the key identifier '${key.keyId}' is configured more than once`);
        if (typeof key.publicKeyPem !== 'string' || !key.publicKeyPem.trim())
            throw new InvalidOnBehalfOfConfiguration(`the signing key '${key.keyId}' has no public key`);
        if (/PRIVATE KEY/i.test(key.publicKeyPem))
            throw new InvalidOnBehalfOfConfiguration(`the signing key '${key.keyId}' is a private key - configure the public key only`);
        const der = pemToDer(key.publicKeyPem);
        if (!der) throw new InvalidOnBehalfOfConfiguration(`the signing key '${key.keyId}' is not an RSA public key in PEM form`);
        const imported = importKey(key.keyId, der);
        void imported.then(result => { if (typeof result === 'string') report?.(result); });
        keys.set(key.keyId, imported);
    }
    const service = options.service?.trim() ? options.service : undefined;

    async function verifyAssertion(token: string, now: number): Promise<VerifiedAssertion | { readonly failure: OnBehalfOfFailure }> {
        const parts = token.split('.');
        const [header, payload, signature] = parts.length === 3 ? parts.map(decodeBase64Url) : [];
        const headerClaims = header && parseJson(header);
        const claims = payload && parseJson(payload);
        if (!headerClaims || !claims || !signature) return { failure: 'malformed-assertion' };
        if ('crit' in headerClaims) return { failure: 'malformed-assertion' };
        if (stringClaim(headerClaims, 'alg') !== 'RS256') return { failure: 'unsupported-algorithm' };
        const keyId = stringClaim(headerClaims, 'kid');
        const key = keyId ? await keys.get(keyId) : undefined;
        if (key === undefined) return { failure: 'unknown-signing-key' };
        if (typeof key === 'string') return { failure: 'misconfigured' };
        if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))
            return { failure: 'invalid-signature' };
        if (stringClaim(claims, 'iss') !== issuer) return { failure: 'invalid-issuer' };
        if (!hasAudience(claims, audience!)) return { failure: 'invalid-audience' };
        const notBefore = timeClaim(claims, 'nbf');
        const expires = timeClaim(claims, 'exp');
        if (notBefore === undefined || expires === undefined) return { failure: 'missing-lifetime' };
        const issuedAt = timeClaim(claims, 'iat') ?? notBefore;
        if (expires - Math.min(issuedAt, notBefore) > maximumLifetime) return { failure: 'lifetime-too-long' };
        if (now + clockSkew < notBefore) return { failure: 'not-yet-valid' };
        if (now - clockSkew >= expires) return { failure: 'expired' };
        if (stringClaim(claims, 'purpose') !== onBehalfOfForwardPurpose) return { failure: 'wrong-purpose' };
        if (service !== undefined && stringClaim(claims, 'svc') !== service) return { failure: 'service-mismatch' };
        const tokenId = stringClaim(claims, 'jti');
        if (!tokenId) return { failure: 'missing-token-id' };
        const subject = stringClaim(claims, 'sub');
        const principalHash = stringClaim(claims, 'principal_hash');
        if (!subject || !principalHash) return { failure: 'principal-mismatch' };
        const actorSubject = isRecord(claims.act) ? stringClaim(claims.act, 'sub') : undefined;
        const actorHash = stringClaim(claims, 'actor_hash');
        if (!actorSubject || !actorHash) return { failure: 'actor-mismatch' };
        return { subject, actorSubject, principalHash, actorHash, tokenId, expires, tenant: stringClaim(claims, 'tenant'),
            method: stringClaim(claims, 'htm'), target: stringClaim(claims, 'htu') };
    }

    return {
        async verify(forward, now) {
            if (forward.actor?.includes(',') || forward.assertion?.includes(',')) return { failure: 'repeated-header' };
            if (!forward.actor?.trim()) return { failure: 'missing-actor' };
            if (!forward.assertion?.trim()) return { failure: 'missing-assertion' };
            const assertion = await verifyAssertion(forward.assertion, now);
            if ('failure' in assertion) return assertion;
            const userId = forward.represented.userId;
            if (!fixedTimeEquals(assertion.principalHash, await sha256Of(forward.principal)) || assertion.subject !== userId ||
                decodeForwardedHeaderValue(forward.principalId) !== userId) return { failure: 'principal-mismatch' };
            if (!fixedTimeEquals(assertion.actorHash, await sha256Of(forward.actor))) return { failure: 'actor-mismatch' };
            if (forward.tenant && assertion.tenant !== forward.tenant) return { failure: 'tenant-mismatch' };
            if (assertion.method !== undefined && assertion.method !== forward.method) return { failure: 'method-mismatch' };
            if (assertion.target !== undefined) {
                const signed = assertion.target.startsWith('/') ? normalizeOnBehalfOfPath(assertion.target) : undefined;
                const received = normalizeOnBehalfOfPath(forward.path);
                if (signed === undefined || received === undefined || signed !== received) return { failure: 'target-mismatch' };
            }
            const actor = readClientPrincipal(forward.actor);
            if (!actor) return { failure: 'invalid-actor' };
            if (actor.userId !== assertion.actorSubject) return { failure: 'actor-mismatch' };
            if (actor.userId === userId) return { failure: 'actor-is-represented-user' };
            if (!replays.tryRecord(assertion.tokenId, assertion.expires + clockSkew, now)) return { failure: 'replayed' };
            return { actor: principalFromClient(actor, actor.userId), validUntil: assertion.expires + clockSkew };
        }
    };
}

/** Whether a request carries either on-behalf header. */
export const carriesOnBehalfOf = (headers: Headers): boolean => headers.has(OnBehalfOfHeaders.actor) || headers.has(OnBehalfOfHeaders.assertion);
