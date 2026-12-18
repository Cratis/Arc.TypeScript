// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { frames, streamPath } from '../../http/for_runArc/given/an_sse_hub.js';
import type { HubFrame } from '../observable/HubFrame.js';
import { HubFrameType } from '../observable/HubFrameType.js';
import { as, callerHost, invocations, refusedCallers } from './given/a_caller_identity_host.js';
import { encode, payloads, queryName } from './given/hub_payloads.js';

should();

const subscribe = (request: unknown) => `${streamPath}?subscribe=${encodeURIComponent(encode({ queryId: 'q', revision: 1, request }))}`;

describe('when an identified caller subscribes with a single GET and a spoofed identity', () => {
    let result: HubFrame;
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const stream = frames(await fetch(`${hub.origin}${subscribe({ queryName, arguments: { filter: 'x', USERID: 'evil', userName: 'evil' } })}`, { headers: as('alice') }));
            await stream.next();
            result = (await stream.next())!;
            await stream.cancel();
        } finally { await hub.close(); }
    });
    it('should deliver a result', () => { result.type.should.equal(HubFrameType.QueryResult); });
    it('should fill the identity from the principal', () => {
        [invocations[0]!.userId, invocations[0]!.userName, invocations[0]!.filter].should.deep.equal(['sub-alice', 'alice@example.com', 'x']);
    });
});

describe('when an identified caller subscribes with a single GET and a malformed ordinary argument', () => {
    let status: number;
    beforeEach(async () => {
        const hub = await callerHost();
        try {
            const response = await fetch(`${hub.origin}${subscribe({ queryName, arguments: { filter: 5 } })}`, { headers: as('alice') });
            status = response.status; await response.body?.cancel();
        } finally { await hub.close(); }
    });
    it('should still be a bad request', () => { status.should.equal(400); });
});

for (const who of refusedCallers) {
    for (const { name, request } of payloads) {
        describe(`when ${who} subscribes with a single GET and ${name}`, () => {
            let types: (HubFrameType | undefined)[]; let status: number;
            beforeEach(async () => {
                const hub = await callerHost();
                try {
                    const response = await fetch(`${hub.origin}${subscribe(request)}`, { headers: as(who) });
                    status = response.status;
                    const stream = frames(response);
                    types = [(await stream.next())?.type, (await stream.next())?.type];
                    await stream.cancel();
                } finally { await hub.close(); }
            });
            it('should open the stream and answer unauthorized, never a bad request', () => {
                status.should.equal(200);
                types.should.deep.equal([HubFrameType.Connected, HubFrameType.Unauthorized]);
            });
            it('should not invoke the query', () => { invocations.length.should.equal(0); });
        });
    }
}
