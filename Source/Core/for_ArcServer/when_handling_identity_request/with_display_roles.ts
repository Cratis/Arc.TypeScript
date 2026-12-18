// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { z } from 'zod';
import { ArcServer, IdentityDetailsWithRoles } from '../../index.js';
import { identityPrincipal } from '../given/an_identity_request.js';

should();
const details = { details: { greeting: 'Hello Ada' }, roles: ['NestedOnly'] };
const schema = z.object({ details: z.object({ greeting: z.string() }), roles: z.array(z.string()) });
const principalRoles = ['Z', 'a', '', 'Z'];

describe.each([
    { name: 'the shared role union', roles: principalRoles, provided: new IdentityDetailsWithRoles(details, ['a', 'A', 'B', ' \t']),
        expected: ['A', 'B', 'Z', 'a'] },
    { name: 'Unicode and padded roles', roles: ['\u0085', '🌿'],
        provided: new IdentityDetailsWithRoles(details, ['\uFEFF', '\uE000', ' Editor ']), expected: [' Editor ', '🌿', '\uE000', '\uFEFF'] },
    { name: 'raw details containing details and roles fields', roles: principalRoles, provided: details, expected: ['Z', 'a'] }
])('when handling an identity request with $name', ({ roles, provided, expected }) => {
    let status: number;
    let body: { roles: string[]; details: unknown };
    let cookie: string;
    beforeEach(async () => {
        const server = new ArcServer({ nativePrincipal: true, identityDetails: { schema, provide: async () => provided } });
        try {
            const response = (await server.handle(new Request('http://arc.invalid/.cratis/me'), {
                principal: { ...identityPrincipal, roles }
            }))!;
            status = response.status;
            body = await response.json();
            cookie = response.headers.get('set-cookie')!;
        } finally { await server.dispose(); }
    });
    it('should return a successful identity', () => status.should.equal(200));
    it('should report only distinct nonblank display roles in ordinal order', () => body.roles.should.deep.equal(expected));
    it('should keep the details payload intact', () => body.details!.should.deep.equal(details));
    it('should report the same identity in the display cookie', () => {
        const encoded = cookie.split(';')[0]!.slice('.cratis-identity='.length);
        JSON.parse(atob(encoded)).should.deep.equal(body);
    });
});
