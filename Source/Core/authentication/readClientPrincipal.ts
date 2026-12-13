// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { decodeBase64Utf8, type ClientPrincipal } from './clientPrincipal.js';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Read a base64 encoded client principal strictly: a non-blank user id, a name, and roles and claims that are all present
 * and well formed, with no field given twice in any casing. Undefined when it is not one.
 */
export function readClientPrincipal(encoded: string): ClientPrincipal | undefined {
    const json = decodeBase64Utf8(encoded);
    if (json === undefined) return undefined;
    let parsed: unknown;
    try { parsed = JSON.parse(json); }
    catch { return undefined; }
    if (!isRecord(parsed)) return undefined;
    const fields = new Map<string, unknown>();
    for (const [key, value] of Object.entries(parsed)) {
        const name = key.toLowerCase();
        if (fields.has(name)) return undefined;
        fields.set(name, value);
    }
    const [provider, userId, userDetails, userRoles, claims] = ['identityprovider', 'userid', 'userdetails', 'userroles', 'claims']
        .map(name => fields.get(name));
    if ((provider !== undefined && provider !== null && typeof provider !== 'string') || typeof userId !== 'string' || !userId.trim() ||
        typeof userDetails !== 'string' || !Array.isArray(userRoles) || userRoles.some(role => typeof role !== 'string') ||
        !Array.isArray(claims) || claims.some(claim => !isRecord(claim) || typeof claim.typ !== 'string' || !claim.typ || typeof claim.val !== 'string'))
        return undefined;
    return { identityProvider: typeof provider === 'string' ? provider : '', userId, userDetails, userRoles: userRoles as string[],
        claims: (claims as { typ: string; val: string }[]).map(claim => ({ typ: claim.typ, val: claim.val })) };
}
