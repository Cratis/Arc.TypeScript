// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { readFileSync } from 'node:fs';
import type { ForwardedBearerVerifier } from '../../ForwardedBearerVerifier.js';
import { ForwardedIdentityNonceReservation } from '../../ForwardedIdentityNonceReservation.js';
import type { ForwardedIdentityNonceStore } from '../../ForwardedIdentityNonceStore.js';
import { ForwardedIdentityV2PublicKey } from '../../ForwardedIdentityV2PublicKey.js';
import type { ForwardedIdentityV2Request } from '../../ForwardedIdentityV2Request.js';
import type { ForwardedIdentityV2Settings } from '../../ForwardedIdentityV2Verifier.js';

/** One case of Arc on .NET's published v2 vectors, pinned under `ContractTests/ForwardedIdentity/v2`. */
export interface Vector {
    readonly name: string;
    readonly replayGroup: string | null;
    readonly envelope: string;
    readonly signingInput: string;
    readonly inputs: {
        readonly method: string;
        readonly path: string;
        readonly aud: string;
        readonly now: number;
        readonly headers: readonly { readonly name: string; readonly value: string }[];
        readonly tenantHeader: string;
        readonly replaySensitive: boolean;
        readonly authenticatedTls: boolean;
        readonly storeAvailable: boolean;
        readonly storeFull: boolean;
        readonly realmIssuer: string;
        readonly verifiedBearer?: { readonly verifier: string; readonly accountKey: { readonly issuer: string; readonly subject: string };
            readonly accepted?: boolean };
    };
    readonly expected: { readonly result: 'accept' | 'reject'; readonly reason: string; readonly callerSource?: string };
}

interface Fixture {
    readonly testKeys: readonly { readonly name: string; readonly keyIds: readonly string[]; readonly publicKeyPem: string; readonly privateKeyPem: string }[];
    readonly cases: readonly Vector[];
}

export const fixture = JSON.parse(readFileSync(new URL('../../../../../../../ContractTests/ForwardedIdentity/v2/forwarded-identity-v2-vectors.json',
    import.meta.url), 'utf8')) as Fixture;

export const vectorKeys = new Map(fixture.testKeys.flatMap(key => key.keyIds.map(id => [id, ForwardedIdentityV2PublicKey.fromPem(id, key.publicKeyPem)] as const)));

/** The snapshot a host would capture: the vector's header occurrences followed by its envelope. */
export const requestOf = (vector: Vector): ForwardedIdentityV2Request => ({
    method: vector.inputs.method, rawTarget: vector.inputs.path,
    headers: [...vector.inputs.headers, { name: 'x-cratis-forwarded-identity-signature', value: vector.envelope }],
    replaySensitive: vector.inputs.replaySensitive, authenticatedHop: vector.inputs.authenticatedTls
});

/** A store that simulates the vector's availability in front of a shared store. */
export const storeFor = (vector: Vector, inner: ForwardedIdentityNonceStore): ForwardedIdentityNonceStore => ({
    reserve: (...args) => vector.inputs.storeAvailable && !vector.inputs.storeFull ? inner.reserve(...args) : ForwardedIdentityNonceReservation.Unavailable
});

/** A bearer verifier that stands for completed local verification, as the vectors describe. */
export const bearerVerifierFor = (vector: Vector): ForwardedBearerVerifier => kind => {
    const bearer = vector.inputs.verifiedBearer;
    if (bearer?.accepted === false || bearer?.verifier !== (kind === 'pat' ? 'pat-verifier' : 'oauth-verifier')) return undefined;
    return { kind, accountKey: bearer.accountKey, principal: { id: 'persisted-person', roles: [], isAuthenticated: true } };
};

export const settingsFor = (vector: Vector, store: ForwardedIdentityNonceStore): ForwardedIdentityV2Settings => ({
    audience: vector.inputs.aud, realmIssuer: vector.inputs.realmIssuer, tenantHeader: vector.inputs.tenantHeader, keys: vectorKeys,
    nonceStore: storeFor(vector, store), bearerVerifier: bearerVerifierFor(vector), now: () => vector.inputs.now
});
