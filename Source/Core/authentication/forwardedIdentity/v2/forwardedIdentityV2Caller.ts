// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';
import { principalFromClient } from '../../clientPrincipal.js';
import { OnBehalfOfHeaders } from '../../onBehalfOf/OnBehalfOfHeaders.js';
import type { OnBehalfOfFailure, OnBehalfOfVerifier } from '../../onBehalfOf/verifyOnBehalfForward.js';
import { ForwardedIdentityV2Headers } from './ForwardedIdentityV2Headers.js';
import type { ForwardedIdentityV2Request } from './ForwardedIdentityV2Request.js';
import type { ForwardedIdentityV2Verification } from './ForwardedIdentityV2Verifier.js';

/**
 * Why a verified v2 envelope builds no caller; reported as the detail of a rejection.
 * - `credential`: a `pat` envelope without its bearer.
 * - `unsupported-profile`: a credential kind or shape this backend does not build a caller from.
 * - `tenant-mismatch`: the tenant headers are empty or disagree.
 * - `metadata`: an invalid token scope or client id.
 * - `invalid-actor`: an on-behalf forward that fails on-behalf verification or names another actor than `x-cratis-act`.
 */
export type ForwardedIdentityV2CallerRefusal = 'credential' | 'unsupported-profile' | 'tenant-mismatch' | 'metadata' | 'invalid-actor';

/** @internal What the caller is built with besides the verification. */
export interface ForwardedIdentityV2CallerSettings {
    readonly onBehalfOf: OnBehalfOfVerifier;
    readonly tenantHeader?: string;
    readonly now: number;
}

const scopeToken = /^[\x21\x23-\x5b\x5d-\x7e]+$/;
const validScopes = (scope: string | undefined): boolean => {
    if (scope === undefined) return true;
    const tokens = scope.split(' ');
    return tokens.every(token => scopeToken.test(token)) && new Set(tokens).size === tokens.length;
};

/**
 * @internal Build the caller of a verified v2 envelope, as Arc on .NET's verified-caller source does: a forwarded bearer's own
 * verifier builds it; otherwise only a direct browser session (no actor, no grant, no on-behalf headers) is built from the
 * signed client principal. Arc for TypeScript also builds an on-behalf session whose on-behalf forward verifies and whose
 * verified actor is the signed `x-cratis-act`; the represented user is the caller and the actor is its `actor`.
 */
export async function forwardedIdentityV2Caller(verification: Extract<ForwardedIdentityV2Verification, { accepted: true }>,
    request: ForwardedIdentityV2Request, settings: ForwardedIdentityV2CallerSettings):
    Promise<{ readonly principal: Principal } | { readonly refusal: ForwardedIdentityV2CallerRefusal; readonly detail?: OnBehalfOfFailure }> {
    if (verification.bearer) return { principal: verification.bearer.principal };
    const { context, headers } = verification;
    if (context.credentialKind === 'pat') return { refusal: 'credential' };
    const onBehalf = [...headers.keys()].filter(name => name.startsWith(ForwardedIdentityV2Headers.onBehalfPrefix));
    const direct = context.credentialKind === 'browser-session' && !context.actor && context.grantId === undefined && onBehalf.length === 0;
    const delegated = context.credentialKind === 'on-behalf-session' && onBehalf.length > 0 &&
        onBehalf.every(name => name === OnBehalfOfHeaders.actor || name === OnBehalfOfHeaders.assertion);
    if (!direct && !delegated) return { refusal: 'unsupported-profile' };
    if (context.tenantTargets.some(target => target.length === 0) || new Set(context.tenantTargets).size > 1) return { refusal: 'tenant-mismatch' };
    if (!validScopes(context.tokenScope) || context.tokenClientId === '') return { refusal: 'metadata' };
    const principal = principalFromClient(verification.principal.client, verification.principal.subject);
    if (direct) return { principal };
    const query = request.rawTarget.indexOf('?');
    const forward = await settings.onBehalfOf.verify({
        principal: headers.get(ForwardedIdentityV2Headers.principalPrefix)!, principalId: headers.get('x-ms-client-principal-id')!,
        represented: verification.principal.client, actor: headers.get(OnBehalfOfHeaders.actor) ?? null,
        assertion: headers.get(OnBehalfOfHeaders.assertion) ?? null, tenant: context.tenantTargets[0] ?? null, method: request.method,
        path: query < 0 ? request.rawTarget : request.rawTarget.slice(0, query)
    }, settings.now);
    if ('failure' in forward) return { refusal: 'invalid-actor', detail: forward.failure };
    if (forward.actor.id !== context.actor!.subject) return { refusal: 'invalid-actor' };
    return { principal: { ...principal, actor: forward.actor } };
}
