// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedIdentityClientCertificateOptions } from './hop/ForwardedIdentityClientCertificateOptions.js';
import type { ForwardedIdentityV2Options } from './v2/ForwardedIdentityV2Options.js';

/** A key an ingress signs forwarded identity with. */
export interface ForwardedIdentityKey {
    /** The case-sensitive key id the envelope names: 1 to 64 of `A-Z`, `a-z`, `0-9`, `_` and `-`. */
    readonly keyId: string;
    /** Exactly 32 random bytes, standard base64 encoded. Supply it from a secret provider, never from a committed file. */
    readonly secretBase64: string;
}

/**
 * Verification of the identity an ingress such as AuthProxy forwards and signs: HMAC-SHA256 versions 1 and 3 with `audience`
 * and `keys`, ES256 version 2 with `v2`, or both while migrating. Bound from `Cratis:Arc:ForwardedIdentity`. With it enabled
 * there is no unsigned fallback: a forwarded credential that is missing its signature, malformed, stale, replayed or signed
 * incorrectly establishes no identity.
 */
export interface ForwardedIdentityOptions {
    /** Turns verification on; nothing is verified, or trusted, unless it is `true`. */
    readonly enabled?: boolean;
    /** The audience the ingress signs v1 and v3 for: printable ASCII, at most 128 characters. Never taken from the request. */
    readonly audience?: string;
    /** One to eight v1 and v3 keys with distinct ids. Keep a rotated-out key until its last envelope has expired (90 seconds). */
    readonly keys?: readonly ForwardedIdentityKey[];
    /** Admission of the immediate forwarding peer by its TLS client certificate; v2 requires it. */
    readonly clientCertificate?: ForwardedIdentityClientCertificateOptions;
    /** The ES256 version 2 envelope. Without `audience` and `keys`, only version 2 is accepted. */
    readonly v2?: ForwardedIdentityV2Options;
}
