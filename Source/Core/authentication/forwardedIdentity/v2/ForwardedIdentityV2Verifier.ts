// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { bindForwardedBearer } from './forwardedBearerBinding.js';
import type { ForwardedBearerVerification, ForwardedBearerVerifier } from './ForwardedBearerVerifier.js';
import { ForwardedIdentityNonceReservation } from './ForwardedIdentityNonceReservation.js';
import type { ForwardedIdentityNonceStore } from './ForwardedIdentityNonceStore.js';
import { canonicalizeForwardedIdentityV2 } from './forwardedIdentityV2Canonicalization.js';
import { readForwardedIdentityV2Context, type ForwardedIdentityV2Context } from './ForwardedIdentityV2Context.js';
import { parseForwardedIdentityV2Envelope, type ForwardedIdentityV2Envelope } from './ForwardedIdentityV2Envelope.js';
import { ForwardedIdentityV2Headers } from './ForwardedIdentityV2Headers.js';
import { verifyForwardedIdentityV2Principal, type ForwardedIdentityV2Principal } from './forwardedIdentityV2Principal.js';
import type { ForwardedIdentityV2PublicKey } from './ForwardedIdentityV2PublicKey.js';
import { ForwardedIdentityV2Rejected, rejectV2 } from './ForwardedIdentityV2Rejected.js';
import type { ForwardedIdentityV2Rejection } from './ForwardedIdentityV2Rejection.js';
import type { ForwardedIdentityV2Request } from './ForwardedIdentityV2Request.js';

/** @internal Explicit verification settings; never inferred from the request. */
export interface ForwardedIdentityV2Settings {
    readonly audience: string;
    readonly realmIssuer: string;
    readonly tenantHeader?: string;
    readonly keys: ReadonlyMap<string, ForwardedIdentityV2PublicKey>;
    readonly nonceStore: ForwardedIdentityNonceStore;
    readonly bearerVerifier?: ForwardedBearerVerifier;
    /** The current time in Unix seconds. */
    readonly now: () => number;
}

/** @internal A complete verification, or a fixed reason and nothing else. */
export type ForwardedIdentityV2Verification =
    | {
        readonly accepted: true;
        readonly context: ForwardedIdentityV2Context;
        readonly principal: ForwardedIdentityV2Principal;
        /** The covered headers by lowercase name. */
        readonly headers: ReadonlyMap<string, string>;
        /** What the bearer's own verifier established, when a bearer was forwarded. */
        readonly bearer?: ForwardedBearerVerification;
    }
    | { readonly accepted: false; readonly reason: ForwardedIdentityV2Rejection };

function readEnvelope(request: ForwardedIdentityV2Request): ForwardedIdentityV2Envelope {
    const signatures = request.headers.filter(header => header.name.toLowerCase() === ForwardedIdentityV2Headers.signature);
    if (signatures.length !== 1) rejectV2('format');
    return parseForwardedIdentityV2Envelope(signatures[0]!.value);
}

async function reserve(settings: ForwardedIdentityV2Settings, envelope: ForwardedIdentityV2Envelope, now: number): Promise<void> {
    let reservation: ForwardedIdentityNonceReservation;
    try { reservation = await settings.nonceStore.reserve(settings.audience, envelope.keyId, envelope.nonce, Number(envelope.timestamp), now); }
    catch { return rejectV2('store'); }
    if (reservation === ForwardedIdentityNonceReservation.Replayed) rejectV2('replay');
    if (reservation !== ForwardedIdentityNonceReservation.Reserved) rejectV2('store');
}

/**
 * @internal Verify the whole v2 contract, in Arc on .NET's order, before reserving the nonce: the admitted hop, the
 * envelope, freshness, the key, the canonical bytes, ES256, the principal, the credential metadata and the forwarded bearer.
 * The nonce is reserved last, so a request that fails any check cannot use it up.
 */
export async function verifyForwardedIdentityV2(settings: ForwardedIdentityV2Settings, request: ForwardedIdentityV2Request):
    Promise<ForwardedIdentityV2Verification> {
    if (!request.authenticatedHop) return { accepted: false, reason: 'hop' };
    try {
        const envelope = readEnvelope(request);
        const now = settings.now();
        if (envelope.timestamp < BigInt(now) - 60n || envelope.timestamp > BigInt(now) + 30n) rejectV2('freshness');
        const key = settings.keys.get(envelope.keyId) ?? rejectV2('key');
        const canonical = canonicalizeForwardedIdentityV2(settings.audience, request, envelope.parts, settings.tenantHeader);
        if (!key.verify(canonical.bytes, envelope.signature)) rejectV2('signature');
        const principal = verifyForwardedIdentityV2Principal(canonical.headers);
        const context = readForwardedIdentityV2Context(canonical.headers, settings.realmIssuer, settings.tenantHeader);
        const bearer = await bindForwardedBearer(request, context, settings.bearerVerifier);
        if (request.replaySensitive) await reserve(settings, envelope, now);
        return { accepted: true, context, principal, headers: canonical.headers, bearer };
    } catch (error) {
        if (error instanceof ForwardedIdentityV2Rejected) return { accepted: false, reason: error.reason };
        throw error;
    }
}
