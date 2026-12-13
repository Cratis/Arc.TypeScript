// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** A key an ingress signs forwarded identity with. */
export interface ForwardedIdentityKey {
    /** The case-sensitive key id the envelope names: 1 to 64 of `A-Z`, `a-z`, `0-9`, `_` and `-`. */
    readonly keyId: string;
    /** Exactly 32 random bytes, standard base64 encoded. Supply it from a secret provider, never from a committed file. */
    readonly secretBase64: string;
}

/**
 * Verification of the identity an ingress such as AuthProxy forwards and signs with HMAC-SHA256. Bound from
 * `Cratis:Arc:ForwardedIdentity`. With it enabled there is no unsigned fallback: a forwarded credential that is
 * missing its signature, malformed, stale, replayed or signed incorrectly establishes no identity.
 */
export interface ForwardedIdentityOptions {
    /** Turns verification on; nothing is verified, or trusted, unless it is `true`. */
    readonly enabled?: boolean;
    /** The audience the ingress signs for: printable ASCII, at most 128 characters. Never taken from the request. */
    readonly audience?: string;
    /** One to eight keys with distinct ids. Keep a rotated-out key until its last envelope has expired (90 seconds). */
    readonly keys?: readonly ForwardedIdentityKey[];
}
