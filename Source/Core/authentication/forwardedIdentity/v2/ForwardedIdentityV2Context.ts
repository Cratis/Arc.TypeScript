// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ForwardedIdentityV2Rejected, rejectV2 } from './ForwardedIdentityV2Rejected.js';
import { decodeBase64Json, decodeBase64UrlExact, isBlank, isJsonObject, numericDate, topLevelMemberCount, unsignedDecimal } from './wireValues.js';

/** @internal The credential kinds the v2 envelope names, exactly as on the wire. */
export type ForwardedCredentialKind = 'browser-session' | 'oauth-grant' | 'pat' | 'on-behalf-session' | 'machine-principal' | 'workload';

/** @internal Validated signed credential metadata: evidence to evaluate, not a claims projection or permissions. */
export interface ForwardedIdentityV2Context {
    readonly credentialKind: ForwardedCredentialKind;
    readonly credentialId: string;
    readonly issuer?: string;
    readonly subject?: string;
    readonly idp?: string;
    readonly authTime?: bigint;
    readonly acr?: string;
    readonly amr?: readonly string[];
    /** The current actor of `x-cratis-act`. */
    readonly actor?: { readonly issuer: string; readonly subject: string };
    readonly grantId?: string;
    readonly policyEpoch?: bigint;
    /** The verified DPoP evidence, or undefined for `none`. */
    readonly senderBinding?: { readonly thumbprint: string; readonly proofId: string };
    readonly forwardedTokenHash?: string;
    /** The values of the tenant headers that are present: `x-cratis-tenant-id`, `tenant-id` and the configured one. */
    readonly tenantTargets: readonly string[];
    readonly tokenScope?: string;
    readonly tokenClientId?: string;
}

const kinds: readonly ForwardedCredentialKind[] = ['browser-session', 'oauth-grant', 'pat', 'on-behalf-session', 'machine-principal', 'workload'];
const personFields = ['x-cratis-issuer', 'x-cratis-subject', 'x-cratis-idp', 'x-cratis-auth-time', 'x-cratis-acr', 'x-cratis-amr', 'x-cratis-act'];
const nonEmptyWhenPresent = ['x-cratis-idp', 'x-cratis-auth-time', 'x-cratis-acr', 'x-cratis-amr', 'x-cratis-act', 'x-cratis-grant-id', 'x-cratis-policy-epoch'];

const required = (headers: ReadonlyMap<string, string>, name: string): string => {
    const value = headers.get(name);
    return value ? value : rejectV2('metadata');
};
const stringField = (value: Record<string, unknown>, name: string): boolean => typeof value[name] === 'string' && !isBlank(value[name]);

function checkActor(actor: unknown, depth: number): asserts actor is Record<string, unknown> {
    if (depth > 8 || !isJsonObject(actor) || !stringField(actor, 'iss') || !stringField(actor, 'sub') ||
        Object.keys(actor).some(field => field !== 'iss' && field !== 'sub' && field !== 'act')) rejectV2('metadata');
    if (Object.hasOwn(actor, 'act')) checkActor(actor.act, depth + 1);
}

function readMethods(headers: ReadonlyMap<string, string>): readonly string[] | undefined {
    const value = headers.get('x-cratis-amr');
    if (value === undefined) return undefined;
    const methods = decodeBase64Json(value).value;
    if (!Array.isArray(methods) || methods.some(method => typeof method !== 'string' || isBlank(method))) rejectV2('metadata');
    return methods as string[];
}

function readActor(headers: ReadonlyMap<string, string>, kind: ForwardedCredentialKind): ForwardedIdentityV2Context['actor'] {
    if (kind === 'on-behalf-session') required(headers, 'x-cratis-act');
    const value = headers.get('x-cratis-act');
    if (value === undefined) return undefined;
    const actor = decodeBase64Json(value).value;
    checkActor(actor, 0);
    required(headers, 'x-cratis-grant-id');
    return { issuer: actor.iss as string, subject: actor.sub as string };
}

function readBinding(binding: string): ForwardedIdentityV2Context['senderBinding'] {
    if (binding === 'none') return undefined;
    const { json, value } = decodeBase64Json(binding);
    if (!isJsonObject(value) || topLevelMemberCount(json) !== 2 || !stringField(value, 'jkt') || !stringField(value, 'jti') ||
        decodeBase64UrlExact(value.jkt as string, 32) === undefined) rejectV2('metadata');
    return { thumbprint: value.jkt as string, proofId: value.jti as string };
}

function checkPersonFields(headers: ReadonlyMap<string, string>, service: boolean, realmIssuer: string): void {
    if (service) {
        if (personFields.some(name => headers.has(name))) rejectV2('metadata');
        return;
    }
    if (required(headers, 'x-cratis-issuer') !== realmIssuer) rejectV2('metadata');
    required(headers, 'x-cratis-subject');
    required(headers, 'x-cratis-idp');
    if (numericDate(required(headers, 'x-cratis-auth-time')) === undefined) rejectV2('metadata');
    required(headers, 'x-cratis-acr');
}

/**
 * @internal Validate the signed credential metadata, after the signature and the principal, against the credential kind.
 * Every failure is `metadata`.
 */
export function readForwardedIdentityV2Context(headers: ReadonlyMap<string, string>, realmIssuer: string, tenantHeader?: string): ForwardedIdentityV2Context {
    try {
        const kind = required(headers, 'x-cratis-credential-kind') as ForwardedCredentialKind;
        if (!kinds.includes(kind)) rejectV2('metadata');
        const credentialId = required(headers, 'x-cratis-credential-id');
        const service = kind === 'machine-principal' || kind === 'workload';
        checkPersonFields(headers, service, realmIssuer);
        if (nonEmptyWhenPresent.some(name => headers.get(name) === '')) rejectV2('metadata');
        const epoch = headers.get('x-cratis-policy-epoch');
        const policyEpoch = epoch === undefined ? undefined : unsignedDecimal(epoch) ?? rejectV2('metadata');
        const amr = readMethods(headers);
        const actor = readActor(headers, kind);
        const senderBinding = readBinding(required(headers, 'x-cratis-sender-binding'));
        const tenantNames = [...new Set(['x-cratis-tenant-id', 'tenant-id', ...tenantHeader === undefined ? [] : [tenantHeader.toLowerCase()]])];
        return {
            credentialKind: kind, credentialId, issuer: headers.get('x-cratis-issuer'), subject: headers.get('x-cratis-subject'),
            idp: headers.get('x-cratis-idp'), authTime: service ? undefined : numericDate(headers.get('x-cratis-auth-time')!),
            acr: headers.get('x-cratis-acr'), amr, actor, grantId: headers.get('x-cratis-grant-id'), policyEpoch, senderBinding,
            forwardedTokenHash: headers.get('x-cratis-forwarded-token-sha256'),
            tenantTargets: tenantNames.filter(name => headers.has(name)).map(name => headers.get(name)!),
            tokenScope: headers.get('x-cratis-token-scope'), tokenClientId: headers.get('x-cratis-token-client-id')
        };
    } catch (error) {
        if (error instanceof ForwardedIdentityV2Rejected) throw error;
        return rejectV2('metadata');
    }
}
