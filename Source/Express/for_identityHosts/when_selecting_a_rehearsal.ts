// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer, AuthenticationStatus } from '@cratis/arc.core';
import { hosts, socket, startHost } from './given/a_real_identity_host.js';

for (const host of hosts) {
    describe(`when ${host} serves a request asking for a rehearsal outside Development`, () => {
        let allowed: { status: number; body: string };
        let refused: { status: number; body: string };
        let confirmed: { status: number; body: string };
        beforeEach(async () => {
            const server = new ArcServer({ environmentName: 'Production', rehearsals: [{ name: 'Staging', authorize: 'Testers' }],
                authorizationPolicies: { Testers: principal => principal.roles.includes('Tester') },
                switching: { allowRehearsalSwitching: true }, audit: { record: () => undefined },
                identityDetails: { schema: z.object({}), provide: () => ({}) },
                authentication: [request => {
                    const role = request.headers.get('Authorization');
                    return role ? { status: AuthenticationStatus.Authenticated, principal: { id: role.toLowerCase(), roles: [role], isAuthenticated: true } }
                        : { status: AuthenticationStatus.Anonymous };
                }] });
            const listener = await startHost(host, server);
            try {
                allowed = await socket(listener.port, false, '/.cratis/me', { Authorization: 'Tester', 'x-cratis-rehearsal': 'Staging' });
                refused = await socket(listener.port, false, '/.cratis/me', { Authorization: 'Reader', 'x-cratis-rehearsal': 'Staging' });
                confirmed = await socket(listener.port, false, '/.cratis/rehearsals/selectable?purpose=select&rehearsal=Staging', { Authorization: 'Tester' });
            } finally { await listener.close(); }
        });
        it('should run the request of an allowed caller in the rehearsal', () => {
            allowed.status.should.equal(200);
            (JSON.parse(allowed.body) as { rehearsal: string }).rehearsal.should.equal('Staging');
        });
        it('should refuse the request of a caller the policy does not allow with 403', () => refused.status.should.equal(403));
        it('should tell the caller it is forbidden', () => JSON.parse(refused.body).should.deep.equal({ refusal: 'forbidden' }));
        it('should confirm the selectable rehearsals to AuthProxy', () =>
            JSON.parse(confirmed.body).should.deep.equal({ rehearsals: ['Staging'], overridePermission: 'none' }));
    });
}
