// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';

/** .NET ClaimTypes equivalents used by the forwarded EasyAuth principal. */
export const microsoftIdentityClaims = Object.freeze({
    name: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name',
    nameIdentifier: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier',
    role: 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role',
    provider: 'urn:cratis:arc:identity:provider'
});

/** The EasyAuth client principal carried, base64 encoded, by `x-ms-client-principal`. */
export interface ClientPrincipal {
    readonly identityProvider: string;
    readonly userId: string;
    readonly userDetails: string;
    readonly userRoles: readonly string[];
    readonly claims: readonly { readonly typ: string; readonly val: string }[];
}

// .NET removes NameIdentifier and sub exactly; only the provider type is case-insensitive.
const asciiLower = (value: string): string => value.replace(/[A-Z]/g, char => char.toLowerCase());
// The person claim is set only from a verified v2 person directory lookup (ForwardedIdentityV2Claims.person).
const reserved = (type: string): boolean => type === microsoftIdentityClaims.nameIdentifier || type === 'sub' ||
    asciiLower(type) === microsoftIdentityClaims.provider || asciiLower(type) === 'urn:cratis:arc:identity:person';

/** Decode the bytes of a standard, canonically padded base64 value as strict UTF-8; undefined when it is not one. */
export function decodeBase64Utf8(encoded: string): string | undefined {
    if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return undefined;
    try {
        const decoded = atob(encoded);
        if (btoa(decoded) !== encoded) return undefined;
        return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(decoded, character => character.charCodeAt(0)));
    } catch { return undefined; }
}

/** Build the Arc principal of a client principal, identified by the subject the ingress forwarded. */
export function principalFromClient(client: ClientPrincipal, id: string) {
    const claims = Object.create(null) as Record<string, string>;
    const claimValues = Object.create(null) as Record<string, string[]>;
    const add = (type: string, value: string): void => {
        claims[type] = value;
        (claimValues[type] ??= []).push(value);
    };
    const roles = [...client.userRoles];
    for (const claim of client.claims) if (!reserved(claim.typ)) {
        add(claim.typ, claim.val);
        if (claim.typ === microsoftIdentityClaims.role) roles.push(claim.val);
    }
    add(microsoftIdentityClaims.name, client.userDetails);
    add(microsoftIdentityClaims.nameIdentifier, id);
    add('sub', id);
    if (client.identityProvider.trim()) add(microsoftIdentityClaims.provider, client.identityProvider);
    // .NET includes userRoles as claims too; keep the original claim dictionary unchanged.
    if (client.userRoles.length) (claimValues[microsoftIdentityClaims.role] ??= []).push(...client.userRoles);
    return { id, name: client.userDetails, roles, isAuthenticated: true, claims, claimValues } satisfies Principal;
}
