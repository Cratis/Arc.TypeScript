// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';

/** Which verifier a forwarded bearer is dispatched to: a personal access token's (`pat`) or the OAuth verifier (`oauth`). */
export type ForwardedBearerVerifierKind = 'pat' | 'oauth';

/** What a bearer verifier established about a forwarded bearer token. */
export interface ForwardedBearerVerification {
    /** The verifier that checked the token; it must be the one the token was dispatched to. */
    readonly kind: ForwardedBearerVerifierKind;
    /** The account the token belongs to; it must equal the envelope's signed `x-cratis-issuer` and `x-cratis-subject`. */
    readonly accountKey: { readonly issuer: string; readonly subject: string };
    /** The caller the request runs for. Only the bearer's own verifier builds it; the envelope never does. */
    readonly principal: Principal;
    /**
     * The tenant the token is bound to; undefined for a tenantless token. As in Arc on .NET, the request must resolve exactly
     * this tenant, and a tenantless token is refused on a request that resolves one.
     */
    readonly tenant?: string;
}

/**
 * Verifies a bearer token AuthProxy forwards under a v2 envelope, the way the application verifies that kind of token itself:
 * revocation, scope ceiling and policy included. A token in the personal access token namespace (`<key>_pat_`) goes to the
 * `pat` verifier, any other to `oauth`. Return undefined, or throw, to refuse it.
 * @param kind The verifier the token was dispatched to.
 * @param authorization The exact `Authorization` header value, `Bearer <token>`. Never log it.
 */
export type ForwardedBearerVerifier = (kind: ForwardedBearerVerifierKind, authorization: string) =>
    ForwardedBearerVerification | undefined | Promise<ForwardedBearerVerification | undefined>;
