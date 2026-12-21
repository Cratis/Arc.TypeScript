// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import type { HubFrame } from '../../../queries/observable/HubFrame.js';
import { HubFrameType } from '../../../queries/observable/HubFrameType.js';
import { eventually } from '../given/a_node_host.js';
import { callerHeaders, frames, sseHub, subscription, withSubscription } from '../given/an_sse_hub.js';

should();

describe('when subscribing with the SSE stream request', () => {
    let received: HubFrame[];
    let observersAfterClose: number;

    beforeEach(async () => {
        const hub = await sseHub({ singleRequestSubscribe: true });
        try {
            const stream = frames(await fetch(`${hub.origin}${withSubscription()}`, { headers: { ...callerHeaders, origin: hub.origin } }));
            received = [(await stream.next())!, (await stream.next())!];
            await stream.cancel();
            await eventually(() => hub.observers === 0);
            observersAfterClose = hub.observers;
        } finally { await hub.close(); }
    });

    it('should send Connected before the first result without a POST', () => {
        received.map(frame => frame.type).should.deep.equal([HubFrameType.Connected, HubFrameType.QueryResult]);
    });
    it('should advertise single-request subscribe', () => { received[0]!.supportsSingleRequestSubscribe!.should.equal(true); });
    it('should assign a connection id rather than accept the supplied id', () => {
        received[0]!.payload!.should.not.equal(subscription.connectionId);
    });
    it('should run the query with the stream caller, tenant and arguments', () => {
        received[1]!.payload!.should.have.property('data').deep.equal({ greeting: 'Hej, världen', caller: 'alice', tenant: 'north' });
    });
    it('should correlate the result with the query id and revision', () => {
        received[1]!.should.include({ queryId: subscription.queryId, revision: subscription.revision });
    });
    it('should release the source when the client disconnects', () => { observersAfterClose.should.equal(0); });
});
