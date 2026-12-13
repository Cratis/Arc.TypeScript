// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AuthenticationHandler } from '../AuthenticationHandler.js';
import type { AuthenticationResult } from '../AuthenticationResult.js';
import { AuthenticationStatus } from '../AuthenticationStatus.js';
import { decodeBase64Utf8, principalFromClient, type ClientPrincipal } from '../clientPrincipal.js';
import { canonicalizeForwardedIdentity, isForwardedIdentityCredential } from './forwardedIdentityCanonicalization.js';
import { isForwardedIdentityKeyId, parseForwardedIdentityEnvelope } from './ForwardedIdentityEnvelope.js';
import { decodeForwardedHeaderValue } from './forwardedHeaderValue.js';
import { ForwardedIdentityHeaders } from './ForwardedIdentityHeaders.js';
import type { ForwardedIdentityOptions } from './ForwardedIdentityOptions.js';
import { ForwardedIdentityReplayCache } from './ForwardedIdentityReplayCache.js';
import { clearForwardedRehearsalProof, recordForwardedRehearsalProof } from './ForwardedRehearsalProof.js';
import { InvalidForwardedIdentityConfiguration } from './InvalidForwardedIdentityConfiguration.js';

/** How a verifier observes time, remembers nonces, finds the tenant header and reports rejections. */
export interface ForwardedIdentityVerifierSettings {
    /** The tenant header the host resolves tenants from; covered like the other identity headers. */
    readonly tenantHeader?: string;
    /** The current time in Unix seconds; defaults to the system clock. */
    readonly now?: () => number;
    /** Where accepted nonces are remembered; defaults to the cache the process shares. */
    readonly replays?: ForwardedIdentityReplayCache;
    /** Receives a fixed reason code for every rejected credential; never a header value or a secret. */
    readonly report?: (reason: ForwardedIdentityRejection) => void;
}

/** Why a forwarded credential was rejected. */
export type ForwardedIdentityRejection = 'forwarded-identity-invalid-input' | 'forwarded-identity-rejected' | 'forwarded-identity-invalid-actor';

interface Configuration {
    readonly audience: string;
    readonly keys: ReadonlyMap<string, Promise<CryptoKey>>;
}

function readConfiguration(options: ForwardedIdentityOptions): Configuration {
    const audience = options.audience;
    if (typeof audience !== 'string' || !audience.trim() || audience.length > 128 || !/^[\x20-\x7e]+$/.test(audience))
        throw new InvalidForwardedIdentityConfiguration('the audience must be 1 to 128 printable ASCII characters');
    const keys = options.keys ?? [];
    if (!Array.isArray(keys) || keys.length < 1 || keys.length > 8)
        throw new InvalidForwardedIdentityConfiguration('configure 1 to 8 keys');
    const imported = new Map<string, Promise<CryptoKey>>();
    for (const [index, key] of keys.entries()) {
        if (!isForwardedIdentityKeyId(key?.keyId))
            throw new InvalidForwardedIdentityConfiguration(`key ${index} must have an id of 1 to 64 of A-Z, a-z, 0-9, _ and -`);
        if (imported.has(key.keyId)) throw new InvalidForwardedIdentityConfiguration(`key ${index} repeats the id of an earlier key`);
        const secret = typeof key.secretBase64 === 'string' && key.secretBase64.length === 44 && /^[A-Za-z0-9+/]{43}=$/.test(key.secretBase64)
            ? Uint8Array.from(atob(key.secretBase64), character => character.charCodeAt(0)) : undefined;
        if (secret?.length !== 32 || btoa(String.fromCharCode(...secret)) !== key.secretBase64)
            throw new InvalidForwardedIdentityConfiguration(`the secret of key ${index} must be exactly 32 bytes, standard base64 encoded`);
        imported.set(key.keyId, crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']));
    }
    return { audience, keys: imported };
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Read the principal strictly: a non-blank user id, a name, and roles and claims that are all present and well formed. */
function readClientPrincipal(encoded: string): ClientPrincipal | undefined {
    const json = decodeBase64Utf8(encoded);
    if (json === undefined) return undefined;
    let parsed: unknown;
    try { parsed = JSON.parse(json); }
    catch { return undefined; }
    if (!isRecord(parsed)) return undefined;
    const fields = new Map<string, unknown>();
    for (const [key, value] of Object.entries(parsed)) {
        const name = key.toLowerCase();
        if (fields.has(name)) return undefined;
        fields.set(name, value);
    }
    const [provider, userId, userDetails, userRoles, claims] = ['identityprovider', 'userid', 'userdetails', 'userroles', 'claims']
        .map(name => fields.get(name));
    if ((provider !== undefined && provider !== null && typeof provider !== 'string') || typeof userId !== 'string' || !userId.trim() ||
        typeof userDetails !== 'string' || !Array.isArray(userRoles) || userRoles.some(role => typeof role !== 'string') ||
        !Array.isArray(claims) || claims.some(claim => !isRecord(claim) || typeof claim.typ !== 'string' || !claim.typ || typeof claim.val !== 'string'))
        return undefined;
    return { identityProvider: typeof provider === 'string' ? provider : '', userId, userDetails, userRoles: userRoles as string[],
        claims: (claims as { typ: string; val: string }[]).map(claim => ({ typ: claim.typ, val: claim.val })) };
}

/**
 * Verify the identity an ingress such as AuthProxy forwards and signs, exactly as Arc on .NET does: HMAC-SHA256 over the
 * audience, key id, timestamp, nonce, method, escaped path and every covered header, a 60 second past and 30 second future
 * window, and a nonce accepted once per process, reserved only after the MAC and the identity bindings succeed.
 *
 * A request without a forwarded credential is anonymous to it. One with a credential is authenticated by the signature or
 * not at all: there is no unsigned fallback. A version 3 envelope also covers the rehearsal, the availability overrides and
 * their permission; what it proves is available from `forwardedRehearsalProofOf(request)`. On-behalf forwarding is not
 * supported, so a request carrying on-behalf headers is rejected.
 * @throws {@link InvalidForwardedIdentityConfiguration} when the options are not valid.
 */
export function signedForwardedIdentity(options: ForwardedIdentityOptions, settings: ForwardedIdentityVerifierSettings = {}): AuthenticationHandler {
    const configuration = readConfiguration(options);
    const now = settings.now ?? (() => Math.floor(Date.now() / 1000));
    const replays = settings.replays ?? ForwardedIdentityReplayCache.shared;
    const outcomes = new WeakMap<Request, Promise<AuthenticationResult>>();
    const reject = (reason: ForwardedIdentityRejection): AuthenticationResult => {
        try { settings.report?.(reason); }
        catch { /* A failing reporter never changes the outcome. */ }
        return { status: AuthenticationStatus.Failed };
    };

    async function verify(request: Request): Promise<AuthenticationResult> {
        clearForwardedRehearsalProof(request);
        if (![...request.headers.keys()].some(isForwardedIdentityCredential)) return { status: AuthenticationStatus.Anonymous };
        const signature = request.headers.get(ForwardedIdentityHeaders.signature);
        const envelope = signature === null ? undefined : parseForwardedIdentityEnvelope(signature);
        const canonical = envelope && canonicalizeForwardedIdentity(request, configuration.audience, envelope, settings.tenantHeader);
        if (!envelope || !canonical) return reject('forwarded-identity-invalid-input');
        const time = now();
        const key = configuration.keys.get(envelope.keyId);
        if (envelope.timestamp < time - 60 || envelope.timestamp > time + 30 || key === undefined ||
            !await crypto.subtle.verify('HMAC', await key, envelope.mac, canonical.bytes)) return reject('forwarded-identity-rejected');
        const client = readClientPrincipal(canonical.headers.get(ForwardedIdentityHeaders.principal)!);
        const subject = decodeForwardedHeaderValue(canonical.headers.get(ForwardedIdentityHeaders.principalId)!);
        if (!client || !subject?.trim() || client.userId !== subject) return reject('forwarded-identity-rejected');
        if ([...canonical.headers.keys()].some(name => name.startsWith(ForwardedIdentityHeaders.onBehalfPrefix)))
            return reject('forwarded-identity-invalid-actor');
        if (!replays.tryReserve(configuration.audience, envelope.keyId, envelope.nonce, envelope.timestamp + 60, time))
            return reject('forwarded-identity-rejected');
        if (envelope.version === 'v3') {
            const [rehearsal, overrides, permission] = ForwardedIdentityHeaders.rehearsal.map(name => canonical.headers.get(name) || undefined);
            recordForwardedRehearsalProof(request, { rehearsal, overrides, permission });
        }
        return { status: AuthenticationStatus.Authenticated, principal: principalFromClient(client, subject) };
    }

    // The same request is authenticated once: asking again returns the first outcome instead of replaying its nonce.
    return request => {
        let outcome = outcomes.get(request);
        if (!outcome) {
            outcome = verify(request);
            outcomes.set(request, outcome);
        }
        return outcome;
    };
}
