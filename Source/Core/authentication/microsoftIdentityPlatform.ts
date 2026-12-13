// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { AuthenticationHandler } from './AuthenticationHandler.js';
import { AuthenticationStatus } from './AuthenticationStatus.js';
import { decodeBase64Utf8, principalFromClient } from './clientPrincipal.js';

export { microsoftIdentityClaims } from './clientPrincipal.js';

const principalSchema = z.object({
    identityProvider: z.string().default(''), userId: z.string().default(''), userDetails: z.string().default(''),
    userRoles: z.array(z.string()).default([]), claims: z.array(z.object({ typ: z.string(), val: z.string() })).default([])
});

/**
 * Decode EasyAuth headers ONLY behind an ingress that removes caller-supplied x-ms-client-principal* headers.
 * Base64 is not authentication. Registration is an explicit trust decision; no header is read by default.
 * To verify headers an ingress signs, configure `forwardedIdentity` instead.
 */
export function microsoftIdentityPlatform(): AuthenticationHandler {
    return request => {
        const id = request.headers.get('x-ms-client-principal-id');
        const name = request.headers.get('x-ms-client-principal-name');
        const encoded = request.headers.get('x-ms-client-principal');
        if (id === null || name === null || encoded === null) return { status: AuthenticationStatus.Anonymous };
        try {
            if (!id || encoded.length > 64 * 1024) throw new Error('Invalid principal');
            const json = decodeBase64Utf8(encoded);
            if (json === undefined) throw new Error('Invalid principal');
            const client = principalSchema.parse(JSON.parse(json));
            return { status: AuthenticationStatus.Authenticated, principal: principalFromClient(client, id) };
        } catch { return { status: AuthenticationStatus.Failed }; }
    };
}
