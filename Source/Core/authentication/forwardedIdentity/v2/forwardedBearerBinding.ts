// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ForwardedBearerVerification, ForwardedBearerVerifier, ForwardedBearerVerifierKind } from './ForwardedBearerVerifier.js';
import type { ForwardedIdentityV2Context } from './ForwardedIdentityV2Context.js';
import type { ForwardedIdentityV2Request } from './ForwardedIdentityV2Request.js';
import { rejectV2 } from './ForwardedIdentityV2Rejected.js';
import { decodeBase64UrlExact } from './wireValues.js';

const patNamespace = /^[a-z0-9-]+_pat_/i;

function fixedTimeEquals(left: Uint8Array, right: Uint8Array): boolean {
    let difference = left.length ^ right.length;
    for (let index = 0; index < Math.max(left.length, right.length); index++) difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
    return difference === 0;
}

async function checkHash(token: string, hash: string): Promise<void> {
    const unpadded = token.replace(/=+$/, '');
    if (!/^[A-Za-z0-9\-._~+/]+$/.test(unpadded)) rejectV2('credential');
    const expected = decodeBase64UrlExact(hash, 32) ?? rejectV2('credential');
    const actual = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
    if (!fixedTimeEquals(expected, actual)) rejectV2('credential');
}

/**
 * @internal Bind a forwarded bearer to the envelope: exactly one `Authorization: Bearer` value whose SHA-256 is the signed
 * `x-cratis-forwarded-token-sha256`, verified by exactly one verifier, for the signed account. A hash without a bearer, a
 * bearer without a hash, any other scheme, a repeated value or a different account is refused as `credential`.
 * @returns undefined when no bearer is forwarded.
 */
export async function bindForwardedBearer(request: ForwardedIdentityV2Request, context: ForwardedIdentityV2Context,
    verifier: ForwardedBearerVerifier | undefined): Promise<ForwardedBearerVerification | undefined> {
    const authorization = request.headers.filter(header => header.name.toLowerCase() === 'authorization');
    if (authorization.length === 0) {
        if (context.forwardedTokenHash !== undefined) rejectV2('credential');
        return undefined;
    }
    const value = authorization[0]!.value;
    if (authorization.length !== 1 || context.forwardedTokenHash === undefined || value.slice(0, 7).toLowerCase() !== 'bearer ')
        rejectV2('credential');
    const token = value.slice(7);
    await checkHash(token, context.forwardedTokenHash);
    const inPatNamespace = patNamespace.test(token);
    if (inPatNamespace && context.credentialKind !== 'pat') rejectV2('credential');
    const kind: ForwardedBearerVerifierKind = inPatNamespace ? 'pat' : 'oauth';
    let result: ForwardedBearerVerification | undefined;
    try { result = await verifier?.(kind, value); }
    catch { rejectV2('credential'); }
    if (result?.kind !== kind || result.accountKey?.issuer !== (context.issuer ?? '') || result.accountKey.subject !== (context.subject ?? '') ||
        !result.principal || (result.tenant !== undefined && typeof result.tenant !== 'string')) rejectV2('credential');
    return result;
}
