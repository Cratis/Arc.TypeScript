// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { exchange } from '../../http/for_runArc/given/a_node_host.js';
import { as, callerHost, invocations, refusedCallers } from './given/a_caller_identity_host.js';

should();

// Availability is decided before authorization (as in .NET), so an unavailable part is refused as unavailable even for an
// unidentified caller, and an available part still refuses that caller before parsing, binding or invoking anything.
for (const who of ['alice', ...refusedCallers]) {
    describe(`when ${who} queries with availability configured and a malformed request`, () => {
        let status: number;
        beforeEach(async () => {
            const hub = await callerHost({ availability: {} });
            try { ({ status } = await exchange(hub.port, `${hub.route('current')}?filter=a&filter=b`, 'GET', as(who))); }
            finally { await hub.close(); }
        });
        it(`should be ${who === 'alice' ? 'a bad request' : 'forbidden, never a bad request'}`, () => { status.should.equal(who === 'alice' ? 400 : 403); });
        it('should not invoke the query', () => { invocations.length.should.equal(0); });
    });
}

