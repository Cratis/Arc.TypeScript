// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer } from '../../../ArcServer.js';
import { defineQuery } from '../../../queries/defineQuery.js';
import { TenantResolverType } from '../../../tenancy/TenantResolverType.js';
import { microsoftIdentityPlatform } from '../../microsoftIdentityPlatform.js';
import { a_forwarded_recipe } from '../given/a_forwarded_recipe.js';

for (const { tenant, status } of [{ tenant: 'north', status: 200 }, { tenant: 'west', status: 403 }]) {
    describe(`when checking repeated memberships for tenant ${tenant}`, () => {
        let server: ArcServer;
        let response: Response;

        beforeEach(async () => {
            server = new ArcServer({
                authentication: [microsoftIdentityPlatform()],
                tenancy: { sources: [TenantResolverType.Fixed], fixedTenantId: tenant, membershipClaim: 'memberships' },
                queries: [defineQuery({ name: 'Ledger', schema: z.object({}), perform: () => 'ledger' })]
            });
            const claims = ['east, north', 'south'].map(val => ({ typ: 'memberships', val }));
            const headers = new a_forwarded_recipe().encode({ claims });
            response = (await server.handle(new Request('http://arc.invalid/api/ledger', { headers })))!;
        });
        afterEach(async () => server.dispose());

        it('should require membership in the selected tenant', () => response.status.should.equal(status));
    });
}
