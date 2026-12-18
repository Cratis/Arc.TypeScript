// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { exchange } from '../../http/for_runArc/given/a_node_host.js';
import { a_query_connection } from '../observable/for_HubConnection/given/a_query_connection.js';
import { HubSubscriptionOutcome } from '../observable/HubSubscriptionOutcome.js';
import { as, callerHost, callerServer, invocations, principals } from './given/a_caller_identity_host.js';

should();

const spellings = ['caller_id', 'callerId', 'CALLERID', 'Caller_Id', 'CALLER-ID'];

for (const spelling of spellings) {
    describe(`when a caller spoofs a snake_case caller identity as '${spelling}'`, () => {
        let status: number; let data: { userId: string };
        beforeEach(async () => {
            const hub = await callerHost();
            try {
                const response = await exchange(hub.port, `${hub.route('snakeCurrent')}?${spelling}=evil`, 'GET', as('alice'));
                status = response.status; data = JSON.parse(response.body).data;
            } finally { await hub.close(); }
        });
        it('should not reject it', () => { status.should.equal(200); });
        it('should keep the principal identity', () => { data.userId.should.equal('sub-alice'); });
    });
}

/** Over 128 distinct spellings of the one declared name: none may count toward the argument limit. */
const spoofed: Record<string, string> = {};
for (let mask = 0; mask < 64 && Object.keys(spoofed).length < 140; mask++) {
    const letters = [...'userid'].map((letter, index) => mask & (1 << index) ? letter.toUpperCase() : letter);
    for (const gap of [-1, 1, 2, 3, 4, 5]) {
        const key = gap < 0 ? letters.join('') : letters.slice(0, gap).join('') + '_' + letters.slice(gap).join('');
        spoofed[key] = 'evil';
    }
}

describe('when an identified caller subscribes on the WebSocket hub with more spoofed identity keys than the argument limit', () => {
    let context: a_query_connection; let outcome: HubSubscriptionOutcome; let failure: unknown;
    beforeEach(async () => {
        invocations.length = 0;
        context = new a_query_connection(callerServer(), principals.alice);
        try { outcome = await context.connection.subscribe('q', 1, { queryName: 'Samples.Mine.live', arguments: { filter: 'x', ...spoofed } }); }
        catch (error) { failure = error; }
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    afterEach(async () => { await context.close(); });
    it('should have generated more keys than the limit', () => { Object.keys(spoofed).length.should.be.greaterThan(128); });
    it('should accept the subscription', () => { (failure === undefined).should.equal(true); outcome.should.equal(HubSubscriptionOutcome.Accepted); });
    it('should still fill the identity from the principal', () => { invocations[0]!.userId.should.equal('sub-alice'); });
});

describe('when an identified caller subscribes on the WebSocket hub to a snake_case caller identity spoofed in camelCase', () => {
    let context: a_query_connection; let failure: unknown;
    beforeEach(async () => {
        invocations.length = 0;
        context = new a_query_connection(callerServer(), principals.alice);
        try { await context.connection.subscribe('q', 1, { queryName: 'Samples.Snake.snakeLive', arguments: { callerId: 'evil' } }); }
        catch (error) { failure = error; }
        await new Promise(resolve => setTimeout(resolve, 20));
    });
    afterEach(async () => { await context.close(); });
    it('should not reject it', () => { (failure === undefined).should.equal(true); });
    it('should keep the principal identity', () => { invocations[0]!.userId.should.equal('sub-alice'); });
});

describe('when a caller spoofs a snake_case caller identity in the structured body', () => {
    let status: number; let data: { userId: string };
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const response = await exchange(hub.port, hub.route('snakeCurrent'), 'QUERY', { ...as('alice'), 'content-type': 'application/json' },
                JSON.stringify({ arguments: { callerId: 'evil' } }));
            status = response.status; data = JSON.parse(response.body).data;
        } finally { await hub.close(); }
    });
    it('should not reject it', () => { status.should.equal(200); });
    it('should keep the principal identity', () => { data.userId.should.equal('sub-alice'); });
});

describe('when a claim carries surrounding whitespace', () => {
    let status: number; let data: { userId: string; userName: string };
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const response = await exchange(hub.port, hub.route('current'), 'GET', as('spaced'));
            status = response.status; data = JSON.parse(response.body).data;
        } finally { await hub.close(); }
    });
    it('should succeed', () => { status.should.equal(200); });
    it('should inject the claims exactly as they are', () => {
        [data.userId, data.userName].should.deep.equal([' sub-spaced ', ' spaced@example.com ']);
    });
});
