// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../../identity/Principal.js';
import { principalFromClient } from '../../clientPrincipal.js';
import type { ForwardedIdentityPersonDirectory } from './ForwardedIdentityPersonDirectory.js';
import { ForwardedIdentityV2Claims } from './ForwardedIdentityV2Claims.js';
import { ForwardedIdentityV2Headers } from './ForwardedIdentityV2Headers.js';
import type { ForwardedIdentityV2Verification } from './ForwardedIdentityV2Verifier.js';
import { isBlank } from './wireValues.js';

/**
 * Why a verified v2 envelope builds no caller, as Arc on .NET's verified-caller source and builder refuse it; reported as the
 * detail of a rejection.
 * - `credential`: a `pat` envelope without its bearer.
 * - `unsupported-profile`: anything but a forwarded bearer or a direct browser session, an on-behalf session included.
 * - `tenant-mismatch`: the tenant headers are empty or disagree.
 * - `metadata`: an invalid token scope or client id.
 * - `missing-required-field`: the account is not linked to a person, or a credential id, client id, identity provider,
 *   authentication context or authentication time that is blank or not positive.
 * - `invalid-account-key`: an issuer that is not an absolute `https` URI, or a subject that is not a canonical UUID v4.
 * - `source-refused`: the person directory failed.
 */
export type ForwardedIdentityV2CallerRefusal = 'credential' | 'unsupported-profile' | 'tenant-mismatch' | 'metadata' | 'missing-required-field' |
    'invalid-account-key' | 'source-refused';

/** @internal The caller of a verified v2 envelope and the tenant it was verified for; undefined for a tenantless caller. */
export interface ForwardedIdentityV2Caller {
    readonly principal: Principal;
    readonly tenant?: string;
}

const scopeToken = /^[\x21\x23-\x5b\x5d-\x7e]+$/;
const canonicalUuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validScopes = (scope: string | undefined): boolean => {
    if (scope === undefined) return true;
    const tokens = scope.split(' ');
    return tokens.every(token => scopeToken.test(token)) && new Set(tokens).size === tokens.length;
};
const isHttpsUri = (value: string): boolean => {
    try { return new URL(value).protocol === 'https:'; }
    catch { return false; }
};

/**
 * @internal Build the caller of a verified v2 envelope exactly as Arc on .NET's verified-caller source and builder do: a forwarded
 * bearer's own verifier builds it; otherwise only a direct browser session (no actor, no grant, no on-behalf headers) of an
 * account the person directory links to a person. Every other profile, an on-behalf session included, is refused.
 */
export async function forwardedIdentityV2Caller(verification: Extract<ForwardedIdentityV2Verification, { accepted: true }>,
    personDirectory: ForwardedIdentityPersonDirectory):
    Promise<ForwardedIdentityV2Caller | { readonly refusal: ForwardedIdentityV2CallerRefusal }> {
    if (verification.bearer) return { principal: verification.bearer.principal, tenant: verification.bearer.tenant };
    const { context, headers } = verification;
    if (context.credentialKind === 'pat') return { refusal: 'credential' };
    // Arc for TypeScript also refuses a browser session that carries on-behalf headers, which no direct session sends.
    const onBehalf = [...headers.keys()].some(name => name.startsWith(ForwardedIdentityV2Headers.onBehalfPrefix));
    if (context.credentialKind !== 'browser-session' || context.actor || context.grantId !== undefined || onBehalf) return { refusal: 'unsupported-profile' };
    if (context.tenantTargets.some(target => target.length === 0) || new Set(context.tenantTargets).size > 1) return { refusal: 'tenant-mismatch' };
    if (!validScopes(context.tokenScope) || context.tokenClientId === '') return { refusal: 'metadata' };
    let person: string | undefined;
    try { person = await personDirectory({ issuer: context.issuer!, subject: context.subject! }); }
    catch { return { refusal: 'source-refused' }; }
    if (typeof person !== 'string') return { refusal: 'missing-required-field' };
    if (isBlank(context.credentialId) || (context.tokenClientId !== undefined && isBlank(context.tokenClientId)) || isBlank(person) ||
        isBlank(context.idp) || (context.acr !== undefined && isBlank(context.acr)) || context.authTime === undefined || context.authTime <= 0n)
        return { refusal: 'missing-required-field' };
    if (!isHttpsUri(context.issuer!) || !canonicalUuidV4.test(context.subject!)) return { refusal: 'invalid-account-key' };
    const principal = principalFromClient(verification.principal.client, verification.principal.subject);
    // The claims are this principal's own; the client principal can never carry the person claim, which is reserved.
    principal.claims[ForwardedIdentityV2Claims.person] = person;
    principal.claimValues[ForwardedIdentityV2Claims.person] = [person];
    return { principal, tenant: context.tenantTargets[0] };
}
