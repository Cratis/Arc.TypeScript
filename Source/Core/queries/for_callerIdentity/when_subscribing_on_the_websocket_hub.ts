// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { a_query_connection } from '../observable/for_HubConnection/given/a_query_connection.js';
import { HubFrameType } from '../observable/HubFrameType.js';
import { HubSubscriptionOutcome } from '../observable/HubSubscriptionOutcome.js';
import { callerServer, invocations, principals, refusedCallers } from './given/a_caller_identity_host.js';

should();

const queryName = 'Samples.Mine.live';

describe('when an identified caller subscribes on the WebSocket hub with a spoofed identity', () => {
    let context: a_query_connection; let outcome: HubSubscriptionOutcome;
    beforeEach(async () => {
        invocations.length = 0;
        context = new a_query_connection(callerServer(), principals.alice);
        outcome = await context.connection.subscribe('q', 1, { queryName, arguments: { filter: 'x', USERID: 'evil', userName: 'evil' } });
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    afterEach(async () => { await context.close(); });
    it('should accept the subscription', () => { outcome.should.equal(HubSubscriptionOutcome.Accepted); });
    it('should fill the identity from the principal', () => {
        [invocations[0]!.userId, invocations[0]!.userName, invocations[0]!.filter].should.deep.equal(['sub-alice', 'alice@example.com', 'x']);
    });
});

describe('when an identified caller subscribes on the WebSocket hub with a malformed ordinary argument', () => {
    let context: a_query_connection; let failure: unknown;
    beforeEach(async () => {
        context = new a_query_connection(callerServer(), principals.alice);
        try { await context.connection.subscribe('q', 1, { queryName, arguments: { filter: 5 } }); } catch (error) { failure = error; }
    });
    afterEach(async () => { await context.close(); });
    it('should still be rejected as a bad request', () => { (failure !== undefined).should.equal(true); });
});

const payloads: { name: string; request: Record<string, unknown> }[] = [
    { name: 'a valid request', request: { queryName } },
    { name: 'a spoofed identity', request: { queryName, arguments: { userId: 'evil', USERNAME: 'evil' } } },
    { name: 'a malformed spoofed value', request: { queryName, arguments: { userId: 5 } } },
    { name: 'a malformed page', request: { queryName, page: -1 } },
    { name: 'malformed sorting', request: { queryName, sortBy: 5 } },
    { name: 'a malformed arguments object', request: { queryName, arguments: 'nope' } },
    { name: 'an unknown key', request: { queryName, nonsense: true } }
];

for (const who of refusedCallers) {
    for (const { name, request } of payloads) {
        describe(`when ${who} subscribes on the WebSocket hub with ${name}`, () => {
            let context: a_query_connection; let outcome: HubSubscriptionOutcome | undefined; let failure: unknown;
            beforeEach(async () => {
                invocations.length = 0;
                context = new a_query_connection(callerServer(), principals[who]);
                try { outcome = await context.connection.subscribe('q', 1, request); } catch (error) { failure = error; }
            });
            afterEach(async () => { await context.close(); });
            it('should be answered as unauthorized, never as a bad request', () => {
                (failure === undefined).should.equal(true);
                outcome!.should.equal(HubSubscriptionOutcome.Unauthorized);
                context.frames.map(frame => frame.type).should.include(HubFrameType.Unauthorized);
            });
            it('should not invoke the query', () => { invocations.length.should.equal(0); });
        });
    }
}
