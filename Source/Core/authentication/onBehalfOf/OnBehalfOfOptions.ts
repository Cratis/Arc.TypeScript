// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** A public key AuthProxy signs on-behalf assertions with. */
export interface OnBehalfOfSigningKey {
    /** The key identifier AuthProxy names in the assertion's `kid`. */
    readonly keyId: string;
    /** The RSA public key, at least 2048 bits, in PEM form. A private key is refused: keep the signing secret in AuthProxy. */
    readonly publicKeyPem: string;
}

/**
 * Verification of on-behalf forwards: AuthProxy forwards a session in which an actor, such as a support person, acts on
 * behalf of a user, with the actor in `x-cratis-on-behalf-actor` and an RS256 assertion binding both in
 * `x-cratis-on-behalf-assertion`. Bound from `Cratis:Arc:OnBehalfOf`. Off by default: until it is enabled, a request carrying
 * either header fails authentication.
 */
export interface OnBehalfOfOptions {
    /** Turns on-behalf forwarding on. */
    readonly enabled?: boolean;
    /** The issuer AuthProxy signs with, its `OnBehalf:Attestation:Issuer`. */
    readonly issuer?: string;
    /** The audience AuthProxy signs for, its `OnBehalf:Attestation:Audience`. */
    readonly audience?: string;
    /** The name of this application in AuthProxy's `Services`; when set, an assertion for another service is refused. */
    readonly service?: string;
    /** The public keys AuthProxy signs with. Add a new key before AuthProxy signs with it; keep an old one until its assertions expire. */
    readonly signingKeys?: readonly OnBehalfOfSigningKey[];
    /** The clock skew allowed on the assertion's lifetime, in seconds; 30 by default. */
    readonly clockSkewSeconds?: number;
}
