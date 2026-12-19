// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { z } from 'zod';
import { ArcServer, defineCommand, defineQuery, IdentityDetailsWithRoles } from '../index.js';
import { identityPrincipal } from './given/an_identity_request.js';
import { runtimePost } from './given/a_runtime_request.js';

should();
describe.each([
    { operation: 'command', request: (headers: Record<string, string>) => runtimePost('/api/protected-command', {}, headers) },
    { operation: 'query', request: (headers: Record<string, string>) => new Request('http://localhost/api/protected-query', { headers }) }
])('when authorizing a $operation after reporting an identity display role', ({ request }) => {
    let reportedRoles: string[];
    let withProviderRole: number;
    let withPrincipalRole: number;
    beforeEach(async () => {
        const schema = z.object({});
        const authorization = { roles: ['B'] };
        const server = new ArcServer({ nativePrincipal: true,
            identityDetails: { schema, provide: () => new IdentityDetailsWithRoles({}, ['B']) },
            commands: [defineCommand({ name: 'ProtectedCommand', schema, authorization, handle: () => true })],
            queries: [defineQuery({ name: 'ProtectedQuery', schema, authorization, perform: () => ['allowed'] })]
        });
        try {
            const identity = (await server.handle(new Request('http://localhost/.cratis/me'), { principal: identityPrincipal }))!;
            reportedRoles = (await identity.json()).roles;
            const headers = { Cookie: identity.headers.get('set-cookie')!.split(';')[0]! };
            withProviderRole = (await server.handle(request(headers), { principal: identityPrincipal }))!.status;
            withPrincipalRole = (await server.handle(request(headers), { principal: { ...identityPrincipal, roles: ['B'] } }))!.status;
        } finally { await server.dispose(); }
    });
    it('should report the provider role in the identity', () => reportedRoles.should.include('B'));
    it('should deny the caller when only the provider supplied the required role', () => withProviderRole.should.equal(403));
    it('should admit the caller when the verified principal has the required role', () => withPrincipalRole.should.equal(200));
});
