// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer } from '../../../ArcServer.js';
import { defineQuery } from '../../../queries/defineQuery.js';
import { microsoftIdentityPlatform } from '../../microsoftIdentityPlatform.js';
import { transformed } from '../../ClaimsTransformation.js';
import { a_forwarded_recipe } from '../given/a_forwarded_recipe.js';

const groups = ['FinanceTeam', 'Support'];

for (const { changeClaims, status } of [{ changeClaims: false, status: 200 }, { changeClaims: true, status: 403 }]) {
    describe(`when checking a repeated forwarded claim${changeClaims ? ' after replacing the claims' : ''}`, () => {
        let server: ArcServer;
        let response: Response;
        let legacyGroup: string | undefined;

        beforeEach(async () => {
            server = new ArcServer({
                authentication: [microsoftIdentityPlatform()],
                claimsTransformations: changeClaims ? [principal => transformed({ ...principal, claims: { groups: 'Support' } })] : [],
                authorizationPolicies: { Finance: principal => {
                    legacyGroup = (principal.claims as Record<string, string>).groups;
                    return principal.claimValues?.groups?.includes('FinanceTeam') ?? false;
                } },
                queries: [defineQuery({ name: 'Ledger', schema: z.object({}),
                    authorization: { policy: 'Finance', authenticated: true }, perform: () => 'ledger' })]
            });
            const headers = new a_forwarded_recipe().encode({ claims: groups.map(val => ({ typ: 'groups', val })) });
            response = (await server.handle(new Request('http://arc.invalid/api/ledger', { headers })))!;
        });
        afterEach(async () => server.dispose());

        it('should grant access only while the forwarded caller has the required group', () => response.status.should.equal(status));
        it('should keep the last group in the original claim dictionary', () => legacyGroup!.should.equal('Support'));
    });
}
