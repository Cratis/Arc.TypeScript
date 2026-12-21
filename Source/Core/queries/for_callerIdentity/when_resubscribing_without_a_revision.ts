// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { a_query_connection } from '../observable/for_HubConnection/given/a_query_connection.js';
import { callerServer, invocations, principals } from './given/a_caller_identity_host.js';
import { queryName } from './given/hub_payloads.js';

should();

const requests = [
    {
        change: 'changes',
        first: { queryName, arguments: { filter: 'x', 'USER-ID': 'first' } },
        second: { queryName, arguments: { filter: 'x', 'USER-ID': 'second' } }
    },
    { change: 'is added', first: { queryName }, second: { queryName, arguments: { 'USER-ID': 'first' } } }
];

for (const { change, first, second } of requests) {
    describe(`when a client resubscribes without a revision and only an identity field ${change}`, () => {
        let context: a_query_connection;
        beforeEach(async () => {
            context = new a_query_connection(callerServer(), principals.alice);
            await context.connection.subscribe('q', undefined, first);
            await context.connection.subscribe('q', undefined, second);
        });
        afterEach(async () => { await context.close(); });

        it('should invoke the query only once with the authenticated identity and the supplied filter', () => {
            invocations.map(({ userId, filter }) => [userId, filter]).should.deep.equal([['sub-alice', first.arguments?.filter]]);
        });
    });
}
