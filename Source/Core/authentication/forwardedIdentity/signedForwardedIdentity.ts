// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AuthenticationHandler } from '../AuthenticationHandler.js';
import type { AuthenticationResult } from '../AuthenticationResult.js';
import { AuthenticationStatus } from '../AuthenticationStatus.js';
import type { Principal } from '../../identity/Principal.js';
import { requestTransportOf } from '../../http/requestTransport.js';
import { principalFromClient } from '../clientPrincipal.js';
import { OnBehalfOfHeaders } from '../onBehalfOf/OnBehalfOfHeaders.js';
import { onBehalfOfVerifier, type OnBehalfOfFailure, type OnBehalfOfVerifier } from '../onBehalfOf/verifyOnBehalfForward.js';
import { readClientPrincipal } from '../readClientPrincipal.js';
import { canonicalizeForwardedIdentity, isForwardedIdentityCredential } from './forwardedIdentityCanonicalization.js';
import { isForwardedIdentityKeyId, parseForwardedIdentityEnvelope } from './ForwardedIdentityEnvelope.js';
import { decodeForwardedHeaderValue } from './forwardedHeaderValue.js';
import { ForwardedIdentityHeaders } from './ForwardedIdentityHeaders.js';
import type { ForwardedIdentityOptions } from './ForwardedIdentityOptions.js';
import { ForwardedIdentityReplayCache } from './ForwardedIdentityReplayCache.js';
import { clearForwardedRehearsalProof, recordForwardedRehearsalProof } from './ForwardedRehearsalProof.js';
import { ForwardedIdentityHopAdmission } from './hop/ForwardedIdentityHopAdmission.js';
import { InvalidForwardedIdentityConfiguration } from './InvalidForwardedIdentityConfiguration.js';
import { captureForwardedIdentityV2Request } from './v2/captureForwardedIdentityV2Request.js';
import { forwardedIdentityV2Caller, type ForwardedIdentityV2CallerRefusal } from './v2/forwardedIdentityV2Caller.js';
import { clearForwardedCallerTenant, recordForwardedCallerTenant } from './v2/ForwardedCallerTenant.js';
import { ForwardedIdentityV2Headers } from './v2/ForwardedIdentityV2Headers.js';
import type { ForwardedIdentityPersonDirectory } from './v2/ForwardedIdentityPersonDirectory.js';
import type { ForwardedIdentityV2Options } from './v2/ForwardedIdentityV2Options.js';
import { ForwardedIdentityV2PublicKey } from './v2/ForwardedIdentityV2PublicKey.js';
import type { ForwardedIdentityV2Rejection } from './v2/ForwardedIdentityV2Rejection.js';
import { verifyForwardedIdentityV2, type ForwardedIdentityV2Settings } from './v2/ForwardedIdentityV2Verifier.js';
import { ProcessLocalForwardedIdentityNonceStore } from './v2/ProcessLocalForwardedIdentityNonceStore.js';

/** How a verifier observes time, remembers nonces, finds the tenant header and reports rejections. */
export interface ForwardedIdentityVerifierSettings {
    /** The tenant header the host resolves tenants from; covered like the other identity headers. */
    readonly tenantHeader?: string;
    /** The current time in Unix seconds; defaults to the system clock. */
    readonly now?: () => number;
    /** Where accepted v1 and v3 nonces are remembered; defaults to the cache the process shares. */
    readonly replays?: ForwardedIdentityReplayCache;
    /**
     * Receives a fixed reason code for every rejected credential, and for every ignored credential from a peer that was not
     * admitted; never a header value or a secret.
     */
    readonly report?: (reason: ForwardedIdentityRejection, detail?: OnBehalfOfFailure | ForwardedIdentityV2Rejection | ForwardedIdentityV2CallerRefusal) => void;
    /**
     * Verifies the on-behalf forwards v1 and v3 signed headers carry; without it, every on-behalf forward is refused. Build one
     * with `onBehalfOfVerifier(options.onBehalfOf)`.
     */
    readonly onBehalfOf?: OnBehalfOfVerifier;
}

/** Why a forwarded credential was rejected. A v2 rejection carries its fixed v2 reason as the detail. */
export type ForwardedIdentityRejection = 'forwarded-identity-invalid-input' | 'forwarded-identity-rejected' | 'forwarded-identity-invalid-actor' |
    'forwarded-identity-v2-rejected';

interface HmacConfiguration {
    readonly audience: string;
    readonly keys: ReadonlyMap<string, Promise<CryptoKey>>;
}

type V2Configuration = Omit<ForwardedIdentityV2Settings, 'tenantHeader' | 'now'> & { readonly personDirectory: ForwardedIdentityPersonDirectory };

interface Configuration {
    readonly hmac?: HmacConfiguration;
    readonly v2?: V2Configuration;
}

function readHmacConfiguration(options: ForwardedIdentityOptions): HmacConfiguration {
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

function readV2Configuration(options: ForwardedIdentityV2Options, clientCertificateRequired: boolean): V2Configuration {
    const { audience, realmIssuer, keys, nonceStore, bearerVerifier, personDirectory } = options;
    if (typeof audience !== 'string' || audience.length > 64 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(audience))
        throw new InvalidForwardedIdentityConfiguration('the v2 audience must be a lowercase slug of 1 to 64 characters, such as orders-api');
    if (typeof realmIssuer !== 'string' || !realmIssuer.trim())
        throw new InvalidForwardedIdentityConfiguration('v2 needs the realm issuer a person\'s x-cratis-issuer names');
    if (!Array.isArray(keys) || keys.length === 0) throw new InvalidForwardedIdentityConfiguration('v2 needs at least one public key');
    const imported = new Map<string, ForwardedIdentityV2PublicKey>();
    for (const key of keys) {
        const publicKey = ForwardedIdentityV2PublicKey.fromPem(key?.keyId, key?.publicKeyPem);
        if (imported.has(publicKey.keyId)) throw new InvalidForwardedIdentityConfiguration('every v2 key needs a distinct id');
        imported.set(publicKey.keyId, publicKey);
    }
    const store = nonceStore === 'process-local' ? new ProcessLocalForwardedIdentityNonceStore()
        : typeof nonceStore === 'object' && nonceStore !== null && typeof nonceStore.reserve === 'function' ? nonceStore : undefined;
    if (!store) throw new InvalidForwardedIdentityConfiguration('v2 needs an explicitly selected nonce store: \'process-local\' or a ForwardedIdentityNonceStore');
    if (bearerVerifier !== undefined && typeof bearerVerifier !== 'function')
        throw new InvalidForwardedIdentityConfiguration('the v2 bearer verifier must be a function');
    if (typeof personDirectory !== 'function')
        throw new InvalidForwardedIdentityConfiguration('v2 needs a person directory that finds the person a verified account is linked to');
    if (!clientCertificateRequired)
        throw new InvalidForwardedIdentityConfiguration('v2 accepts identity only from an admitted client certificate: set clientCertificate.required');
    return { audience, realmIssuer, keys: imported, nonceStore: store, bearerVerifier, personDirectory };
}

function readConfiguration(options: ForwardedIdentityOptions): Configuration {
    // Without v2, the HMAC settings are required, as before; with it they are optional and v1 and v3 are refused.
    const hmac = options.v2 === undefined || options.audience !== undefined || options.keys !== undefined ? readHmacConfiguration(options) : undefined;
    const v2 = options.v2 === undefined ? undefined : readV2Configuration(options.v2, options.clientCertificate?.required === true);
    return { hmac, v2 };
}

/** Whether a header carries a forwarded credential: the signature, a principal, an on-behalf header or, with v2, its metadata. */
const carriesCredential = (request: Request, v2: boolean): boolean => [...request.headers.keys()].some(name => isForwardedIdentityCredential(name) ||
    (v2 && ForwardedIdentityV2Headers.metadata.includes(name)));

/**
 * Verify the identity an ingress such as AuthProxy forwards and signs, exactly as Arc on .NET does.
 *
 * Versions 1 and 3 are HMAC-SHA256 over the audience, key id, timestamp, nonce, method, escaped path and every covered
 * header, with a 60 second past and 30 second future window and a nonce accepted once per process, reserved only after the
 * MAC and the identity bindings succeed. A version 3 envelope also covers the rehearsal, the availability overrides and their
 * permission; what it proves is available from `forwardedRehearsalProofOf(request)`.
 *
 * Version 2 is ES256 over the same frames under its own domain separator, with the credential metadata headers, the forwarded
 * bearer binding and an explicitly selected nonce store, accepted only from a peer admitted by its client certificate. It never
 * covers a rehearsal. As in Arc on .NET, only a forwarded bearer's verifier or a direct browser session of an account the person
 * directory links builds a caller, and the request must resolve the tenant it was verified for; an on-behalf session is refused.
 * With only `v2` configured, versions 1 and 3 are refused.
 *
 * A request without a forwarded credential is anonymous to it. One with a credential is authenticated by the signature or
 * not at all: there is no unsigned fallback. When client certificate admission is required, a v1 or v3 credential from a
 * peer that was not admitted is ignored, as Arc on .NET ignores it. A v1 or v3 on-behalf forward, an actor acting on behalf of
 * the user, is verified by the `onBehalfOf` setting as Arc on .NET verifies it, and the actor becomes the principal's `actor`.
 * @throws {@link InvalidForwardedIdentityConfiguration} when the options are not valid.
 */
export function signedForwardedIdentity(options: ForwardedIdentityOptions, settings: ForwardedIdentityVerifierSettings = {}): AuthenticationHandler {
    const configuration = readConfiguration(options);
    const now = settings.now ?? (() => Math.floor(Date.now() / 1000));
    const replays = settings.replays ?? ForwardedIdentityReplayCache.shared;
    const onBehalfOf = settings.onBehalfOf ?? onBehalfOfVerifier(undefined);
    const outcomes = new WeakMap<Request, Promise<AuthenticationResult>>();
    const reject = (reason: ForwardedIdentityRejection, detail?: OnBehalfOfFailure | ForwardedIdentityV2Rejection | ForwardedIdentityV2CallerRefusal): AuthenticationResult => {
        try { settings.report?.(reason, detail); }
        catch { /* A failing reporter never changes the outcome. */ }
        return { status: AuthenticationStatus.Failed };
    };

    async function verifyV2(request: Request, v2: V2Configuration): Promise<AuthenticationResult> {
        const transport = requestTransportOf(request);
        const captured = captureForwardedIdentityV2Request(request.method, transport, settings.tenantHeader);
        if ('reason' in captured) {
            if (captured.reason === 'hop') transport?.reportHop();
            return reject('forwarded-identity-v2-rejected', captured.reason);
        }
        const time = now();
        const verification = await verifyForwardedIdentityV2({ ...v2, tenantHeader: settings.tenantHeader, now: () => time }, captured.request);
        if (!verification.accepted) return reject('forwarded-identity-v2-rejected', verification.reason);
        const caller = await forwardedIdentityV2Caller(verification, v2.personDirectory);
        if ('refusal' in caller) return reject('forwarded-identity-v2-rejected', caller.refusal);
        // Tenant resolution refuses the caller unless the request resolves exactly this tenant.
        recordForwardedCallerTenant(request, caller.tenant);
        return { status: AuthenticationStatus.Authenticated, principal: caller.principal };
    }

    async function verifyHmac(request: Request, hmac: HmacConfiguration): Promise<AuthenticationResult> {
        const signature = request.headers.get(ForwardedIdentityHeaders.signature);
        const envelope = signature === null ? undefined : parseForwardedIdentityEnvelope(signature);
        const canonical = envelope && canonicalizeForwardedIdentity(request, hmac.audience, envelope, settings.tenantHeader);
        if (!envelope || !canonical) return reject('forwarded-identity-invalid-input');
        const time = now();
        const key = hmac.keys.get(envelope.keyId);
        if (envelope.timestamp < time - 60 || envelope.timestamp > time + 30 || key === undefined ||
            !await crypto.subtle.verify('HMAC', await key, envelope.mac, canonical.bytes)) return reject('forwarded-identity-rejected');
        const client = readClientPrincipal(canonical.headers.get(ForwardedIdentityHeaders.principal)!);
        const subject = decodeForwardedHeaderValue(canonical.headers.get(ForwardedIdentityHeaders.principalId)!);
        if (!client || !subject?.trim() || client.userId !== subject) return reject('forwarded-identity-rejected');
        const onBehalfHeaders = [...canonical.headers.keys()].filter(name => name.startsWith(ForwardedIdentityHeaders.onBehalfPrefix));
        // Only the actor and its assertion are defined; any other on-behalf header is not one Arc can verify.
        if (onBehalfHeaders.some(name => name !== OnBehalfOfHeaders.actor && name !== OnBehalfOfHeaders.assertion))
            return reject('forwarded-identity-invalid-actor');
        if (!replays.tryReserve(hmac.audience, envelope.keyId, envelope.nonce, envelope.timestamp + 60, time))
            return reject('forwarded-identity-rejected');
        let principal: Principal = principalFromClient(client, subject);
        if (onBehalfHeaders.length) {
            const tenant = settings.tenantHeader ? canonical.headers.get(settings.tenantHeader.toLowerCase()) ?? null : null;
            const forward = await onBehalfOf.verify({ principal: canonical.headers.get(ForwardedIdentityHeaders.principal)!,
                principalId: canonical.headers.get(ForwardedIdentityHeaders.principalId)!, represented: client,
                actor: canonical.headers.get(OnBehalfOfHeaders.actor) ?? null, assertion: canonical.headers.get(OnBehalfOfHeaders.assertion) ?? null,
                tenant, method: request.method, path: new URL(request.url).pathname }, time);
            if ('failure' in forward) return reject('forwarded-identity-invalid-actor', forward.failure);
            principal = { ...principal, actor: forward.actor };
        }
        if (envelope.version === 'v3') {
            const [rehearsal, overrides, permission] = ForwardedIdentityHeaders.rehearsal.map(name => canonical.headers.get(name) || undefined);
            recordForwardedRehearsalProof(request, { rehearsal, overrides, permission });
        }
        return { status: AuthenticationStatus.Authenticated, principal };
    }

    async function verify(request: Request): Promise<AuthenticationResult> {
        clearForwardedRehearsalProof(request);
        clearForwardedCallerTenant(request);
        if (!carriesCredential(request, configuration.v2 !== undefined)) return { status: AuthenticationStatus.Anonymous };
        const isV2 = request.headers.get(ForwardedIdentityHeaders.signature)?.startsWith('v2.') === true;
        if (configuration.v2 && (isV2 || !configuration.hmac)) return verifyV2(request, configuration.v2);
        const transport = requestTransportOf(request);
        const hop = transport?.hop() ?? ForwardedIdentityHopAdmission.NotRequired;
        if (hop !== ForwardedIdentityHopAdmission.NotRequired && hop !== ForwardedIdentityHopAdmission.Authenticated) {
            transport?.reportHop();
            return { status: AuthenticationStatus.Anonymous };
        }
        return verifyHmac(request, configuration.hmac!);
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
