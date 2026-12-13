// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import type { AuthenticationHandler } from './AuthenticationHandler.js';
import { AuthenticationStatus } from './AuthenticationStatus.js';
import { decodeBase64Utf8, principalFromClient } from './clientPrincipal.js';
import type { OnBehalfOfOptions } from './onBehalfOf/OnBehalfOfOptions.js';
import { carriesOnBehalfOf, onBehalfOfVerifier } from './onBehalfOf/verifyOnBehalfForward.js';
import { OnBehalfOfHeaders } from './onBehalfOf/OnBehalfOfHeaders.js';
import { readClientPrincipal } from './readClientPrincipal.js';
import { requestTransportOf } from '../http/requestTransport.js';
import { ForwardedIdentityHopAdmission } from './forwardedIdentity/hop/ForwardedIdentityHopAdmission.js';

/** How the EasyAuth header handler verifies on-behalf forwards. */
export interface MicrosoftIdentityPlatformOptions {
    /** Verifies an actor acting on behalf of the user; without it, a request carrying an on-behalf header is not authenticated. */
    readonly onBehalfOf?: OnBehalfOfOptions;
    /** The tenant header the host reads, which an on-behalf assertion is bound to; `x-cratis-tenant-id` by default. */
    readonly tenantHeader?: string;
    /** The current time in Unix seconds; defaults to the system clock. */
    readonly now?: () => number;
}

export { microsoftIdentityClaims } from './clientPrincipal.js';

const principalSchema = z.object({
    identityProvider: z.string().default(''), userId: z.string().default(''), userDetails: z.string().default(''),
    userRoles: z.array(z.string()).default([]), claims: z.array(z.object({ typ: z.string(), val: z.string() })).default([])
});

/**
 * Decode EasyAuth headers ONLY behind an ingress that removes caller-supplied x-ms-client-principal* headers.
 * Base64 is not authentication. Registration is an explicit trust decision; no header is read by default.
 * To verify headers an ingress signs, configure `forwardedIdentity` instead. With `forwardedIdentity.clientCertificate.required`,
 * the headers are read only from a peer admitted by its client certificate, as Arc on .NET reads them.
 *
 * An on-behalf forward is verified as Arc on .NET verifies it, against `options.onBehalfOf`; a request carrying either
 * on-behalf header is authenticated only when the forward passes every check, with the actor as the principal's `actor`.
 * @throws {@link InvalidOnBehalfOfConfiguration} when enabled on-behalf options cannot verify anything.
 */
export function microsoftIdentityPlatform(options: MicrosoftIdentityPlatformOptions = {}): AuthenticationHandler {
    const onBehalfOf = onBehalfOfVerifier(options.onBehalfOf);
    const tenantHeader = options.tenantHeader ?? 'x-cratis-tenant-id';
    const now = options.now ?? (() => Math.floor(Date.now() / 1000));
    return async request => {
        const transport = requestTransportOf(request);
        const hop = transport?.hop() ?? ForwardedIdentityHopAdmission.NotRequired;
        if (hop !== ForwardedIdentityHopAdmission.NotRequired && hop !== ForwardedIdentityHopAdmission.Authenticated) {
            if ([...request.headers.keys()].some(name => name.startsWith('x-ms-client-principal') || name.startsWith('x-cratis-on-behalf')))
                transport?.reportHop();
            return { status: AuthenticationStatus.Anonymous };
        }
        const id = request.headers.get('x-ms-client-principal-id');
        const name = request.headers.get('x-ms-client-principal-name');
        const encoded = request.headers.get('x-ms-client-principal');
        // An on-behalf forward without the represented user's headers identifies nobody it could act for.
        if (id === null || name === null || encoded === null)
            return { status: carriesOnBehalfOf(request.headers) ? AuthenticationStatus.Failed : AuthenticationStatus.Anonymous };
        try {
            if (!id || encoded.length > 64 * 1024) throw new Error('Invalid principal');
            const json = decodeBase64Utf8(encoded);
            if (json === undefined) throw new Error('Invalid principal');
            const client = principalSchema.parse(JSON.parse(json));
            const principal = principalFromClient(client, id);
            if (!carriesOnBehalfOf(request.headers)) return { status: AuthenticationStatus.Authenticated, principal };
            const represented = readClientPrincipal(encoded);
            if (!represented) return { status: AuthenticationStatus.Failed };
            const forward = await onBehalfOf.verify({ principal: encoded, principalId: id, represented,
                actor: request.headers.get(OnBehalfOfHeaders.actor), assertion: request.headers.get(OnBehalfOfHeaders.assertion),
                tenant: request.headers.get(tenantHeader), method: request.method, path: new URL(request.url).pathname }, now());
            if ('failure' in forward) return { status: AuthenticationStatus.Failed };
            return { status: AuthenticationStatus.Authenticated, principal: { ...principal, actor: forward.actor } };
        } catch { return { status: AuthenticationStatus.Failed }; }
    };
}
