// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedBearerVerifier } from './ForwardedBearerVerifier.js';
import type { ForwardedIdentityNonceStore } from './ForwardedIdentityNonceStore.js';
import type { ForwardedIdentityPersonDirectory } from './ForwardedIdentityPersonDirectory.js';

/** A P-256 public key AuthProxy signs v2 envelopes for this backend with. */
export interface ForwardedIdentityV2Key {
    /** The case-sensitive key id the envelope names: 1 to 64 of `A-Z`, `a-z`, `0-9`, `_` and `-`. */
    readonly keyId: string;
    /** The public key, `-----BEGIN PUBLIC KEY-----`. A private key is refused; it stays with AuthProxy. */
    readonly publicKeyPem: string;
}

/**
 * Verification of the ES256 signed forwarded identity v2 envelope. Bound from `Cratis:Arc:ForwardedIdentity:V2`. It needs
 * `forwardedIdentity.enabled` and an admitted client certificate on every request (`forwardedIdentity.clientCertificate`).
 */
export interface ForwardedIdentityV2Options {
    /** The audience of this backend in the resource catalog: a lowercase slug of 1 to 64 characters, such as `orders-api`. */
    readonly audience?: string;
    /** The exact realm issuer a person's `x-cratis-issuer` must name, such as `https://identity.example.com`. */
    readonly realmIssuer?: string;
    /** The public keys, with distinct ids. During rotation configure both; keep the old one 90 seconds after its last use. */
    readonly keys?: readonly ForwardedIdentityV2Key[];
    /**
     * Where accepted nonces are reserved. There is no default: choose `'process-local'` for one process or local development,
     * or give a fleet-wide {@link ForwardedIdentityNonceStore} that every replica shares.
     */
    readonly nonceStore?: 'process-local' | ForwardedIdentityNonceStore;
    /** Verifies a bearer token AuthProxy forwards with the envelope; without it, a forwarded bearer is refused. */
    readonly bearerVerifier?: ForwardedBearerVerifier;
    /**
     * Finds the persisted person a verified account is linked to. Required, as in Arc on .NET: a direct browser session builds
     * a caller only for a linked account, and the person's id becomes the `urn:cratis:arc:identity:person` claim.
     */
    readonly personDirectory?: ForwardedIdentityPersonDirectory;
}
