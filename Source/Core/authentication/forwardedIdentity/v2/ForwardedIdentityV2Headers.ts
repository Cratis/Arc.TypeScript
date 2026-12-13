// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

const signature = 'x-cratis-forwarded-identity-signature';
const principalPrefix = 'x-ms-client-principal';
const onBehalfPrefix = 'x-cratis-on-behalf';
const covered = [
    'x-cratis-token-client-id', 'x-cratis-token-scope', 'x-cratis-tenant-id', 'tenant-id', 'x-cratis-microservice', 'service-id',
    'x-cratis-credential-kind', 'x-cratis-credential-id', 'x-cratis-issuer', 'x-cratis-subject', 'x-cratis-idp', 'x-cratis-auth-time',
    'x-cratis-acr', 'x-cratis-amr', 'x-cratis-act', 'x-cratis-grant-id', 'x-cratis-policy-epoch', 'x-cratis-sender-binding',
    'x-cratis-forwarded-token-sha256'
] as const;
const coveredSet: ReadonlySet<string> = new Set(covered);
// Only ASCII letters change case in a header name; the name is matched case-insensitively.
const lower = (name: string): string => name.replace(/[A-Z]/g, character => character.toLowerCase());

/**
 * The header names of the signed forwarded identity v2 wire contract. An application that accepts another credential on
 * selected endpoints refuses these headers there, without duplicating the names. Names are matched case-insensitively.
 */
export const ForwardedIdentityV2Headers = {
    /** The envelope: `v2.<kid>.<ts>.<nonce>.<sig>`. */
    signature,
    /** Every header whose name starts with it is covered: the client principal, its id and its name. */
    principalPrefix,
    /** Every header whose name starts with it is covered: the on-behalf forward. */
    onBehalfPrefix,
    /** The exact names the signature covers, besides the two prefix families and the configured tenant header. */
    covered,
    /** The v2 credential metadata headers; only the edge sets them, so they mark a forwarded credential. */
    metadata: covered.slice(6) as readonly string[],

    /** Whether a header is the signature header or one the signature covers, including the configured tenant header. */
    includes(name: string, tenantHeader?: string): boolean {
        return lower(name) === signature || isCoveredByForwardedIdentityV2(name, tenantHeader);
    }
} as const;

/** @internal Whether the v2 signature covers a header; never the signature header itself. */
export function isCoveredByForwardedIdentityV2(name: string, tenantHeader?: string): boolean {
    const value = lower(name);
    return value !== signature && (value.startsWith(principalPrefix) || value.startsWith(onBehalfPrefix) || coveredSet.has(value) ||
        (tenantHeader !== undefined && value === lower(tenantHeader)));
}
