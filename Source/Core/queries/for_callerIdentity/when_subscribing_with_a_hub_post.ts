// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { exchange } from '../../http/for_runArc/given/a_node_host.js';
import { frames, streamPath } from '../../http/for_runArc/given/an_sse_hub.js';
import { HubFrameType } from '../observable/HubFrameType.js';
import { as, callerHost, invocations, refusedCallers } from './given/a_caller_identity_host.js';
import { payloads, queryName } from './given/hub_payloads.js';

should();

async function post(who: string, request: unknown, expectFrame = true) {
    const hub = await callerHost();
    try {
        const stream = frames(await fetch(`${hub.origin}${streamPath}`, { headers: as(who) }));
        const connected = (await stream.next())!;
        const response = await exchange(hub.port, `${streamPath}/subscribe`, 'POST', { ...as(who), 'content-type': 'application/json' },
            JSON.stringify({ connectionId: connected.payload, queryId: 'q', revision: 1, request }));
        const frame = expectFrame ? (await stream.next())! : undefined;
        await stream.cancel();
        return { status: response.status, frame };
    } finally { await hub.close(); }
}

describe('when an identified caller subscribes with a hub POST and a spoofed identity', () => {
    let outcome: Awaited<ReturnType<typeof post>>;
    beforeEach(async () => { outcome = await post('alice', { queryName, arguments: { filter: 'x', USERID: 'evil', userName: 'evil' } }); });
    it('should accept the subscription', () => { outcome.status.should.equal(200); });
    it('should deliver a result', () => { outcome.frame!.type.should.equal(HubFrameType.QueryResult); });
    it('should fill the identity from the principal', () => {
        [invocations[0]!.userId, invocations[0]!.userName].should.deep.equal(['sub-alice', 'alice@example.com']);
    });
});

describe('when an identified caller subscribes with a hub POST and a malformed ordinary argument', () => {
    let outcome: Awaited<ReturnType<typeof post>>;
    beforeEach(async () => { outcome = await post('alice', { queryName, arguments: { filter: 5 } }, false); });
    it('should still be a bad request', () => { outcome.status.should.equal(400); });
});

for (const who of refusedCallers) {
    for (const { name, request } of payloads) {
        describe(`when ${who} subscribes with a hub POST and ${name}`, () => {
            let outcome: Awaited<ReturnType<typeof post>>;
            beforeEach(async () => { outcome = await post(who, request); });
            // The hub POST maps every unauthorized outcome to 401, exactly as it does for an ordinary authorization refusal.
            it('should refuse the subscription as unauthorized, never as a bad request', () => { outcome.status.should.equal(401); });
            it('should send the unauthorized frame', () => { outcome.frame!.type.should.equal(HubFrameType.Unauthorized); });
            it('should not invoke the query', () => { invocations.length.should.equal(0); });
        });
    }
}
