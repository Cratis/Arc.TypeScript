// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ClientPrincipal } from '../../clientPrincipal.js';
import { ForwardedIdentityV2Rejected, rejectV2 } from './ForwardedIdentityV2Rejected.js';
import { decodeBase64Json, isBlank, isJsonObject } from './wireValues.js';

const personSubject = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** @internal The verified client principal and the subject it is bound to. */
export interface ForwardedIdentityV2Principal {
    readonly client: ClientPrincipal;
    readonly subject: string;
}

// RFC 8187: `UTF-8''` followed by percent escapes of UTF-8 bytes; any other value is the subject as is.
function decodeSubject(id: string): string {
    if (id.slice(0, 7).toLowerCase() !== "utf-8''") return id;
    const bytes: number[] = [];
    for (let index = 7; index < id.length; index++) {
        if (id[index] !== '%') {
            bytes.push(id.charCodeAt(index));
            continue;
        }
        if (!/^[0-9A-Fa-f]{2}$/.test(id.slice(index + 1, index + 3))) rejectV2('identity');
        bytes.push(Number.parseInt(id.slice(index + 1, index + 3), 16));
        index += 2;
    }
    return utf8.decode(Uint8Array.from(bytes));
}

function readClient(encoded: string, name: string): ClientPrincipal {
    const root = decodeBase64Json(encoded).value;
    if (!isJsonObject(root)) rejectV2('identity');
    const { userId, userRoles, claims, identityProvider, userDetails } = root;
    if (typeof userId !== 'string' || isBlank(userId)) rejectV2('identity');
    if (!Array.isArray(userRoles) || userRoles.some(role => typeof role !== 'string' || isBlank(role))) rejectV2('identity');
    if (!Array.isArray(claims) || claims.some(claim => !isJsonObject(claim) || typeof claim.typ !== 'string' || isBlank(claim.typ) ||
        typeof claim.val !== 'string')) rejectV2('identity');
    return {
        identityProvider: typeof identityProvider === 'string' ? identityProvider : '', userId,
        userDetails: typeof userDetails === 'string' ? userDetails : name, userRoles: userRoles as string[],
        claims: (claims as { typ: string; val: string }[]).map(claim => ({ typ: claim.typ, val: claim.val }))
    };
}

/**
 * @internal Check the principal after the signature: strict base64, UTF-8 and JSON, a non-blank `userId` equal to the
 * RFC 8187 decoded principal id, and for a person a lowercase UUID v4 subject equal to a present `x-cratis-subject`.
 */
export function verifyForwardedIdentityV2Principal(headers: ReadonlyMap<string, string>): ForwardedIdentityV2Principal {
    let principal: ForwardedIdentityV2Principal;
    try {
        const client = readClient(headers.get('x-ms-client-principal')!, headers.get('x-ms-client-principal-name')!);
        principal = { client, subject: decodeSubject(headers.get('x-ms-client-principal-id')!) };
    } catch (error) {
        if (error instanceof ForwardedIdentityV2Rejected) throw error;
        return rejectV2('identity');
    }
    if (principal.subject !== principal.client.userId) rejectV2('identity');
    const kind = headers.get('x-cratis-credential-kind');
    const service = kind === 'machine-principal' || kind === 'workload';
    const explicit = headers.get('x-cratis-subject');
    if (!service && (!personSubject.test(principal.subject) || (explicit !== undefined && explicit.length > 0 && explicit !== principal.subject)))
        rejectV2('identity');
    return principal;
}
