// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { z } from 'zod';
import { ArcServer, IdentityDetailsWithRoles } from '../../index.js';
import { identityPrincipal } from '../given/an_identity_request.js';

should();
describe('when issuing an identity cookie with oversized display roles', () => {
    const oversizedRole = 'LongDisplayRole'.repeat(240);
    let response: Response;
    let body: string;
    beforeEach(async () => {
        const server = new ArcServer({ nativePrincipal: true,
            identityDetails: { schema: z.object({}), provide: () => new IdentityDetailsWithRoles({}, [oversizedRole]) } });
        try {
            response = (await server.handle(new Request('http://arc.invalid/.cratis/me'), { principal: identityPrincipal }))!;
            body = await response.text();
        } finally { await server.dispose(); }
    });
    it('should reject an identity that cannot fit in the cookie', () => response.status.should.equal(500));
    it('should not issue a display cookie', () => response.headers.has('set-cookie').should.equal(false));
    it('should not expose the roles in the failure response', () => body.should.not.contain(oversizedRole));
});
