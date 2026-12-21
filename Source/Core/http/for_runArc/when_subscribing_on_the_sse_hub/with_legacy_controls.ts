// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import type { HubFrame } from '../../../queries/observable/HubFrame.js';
import { HubFrameType } from '../../../queries/observable/HubFrameType.js';
import { exchange, eventually } from '../given/a_node_host.js';
import { callerHeaders, frames, sseHub, streamPath, subscription } from '../given/an_sse_hub.js';

should();

for (const enabled of [false, true]) {
    describe(`when using legacy SSE controls with single-request subscribe ${enabled ? 'enabled' : 'disabled'}`, () => {
        let connected: HubFrame;
        let result: HubFrame;
        let statuses: number[];
        let calls: number;

        beforeEach(async () => {
            const hub = await sseHub(enabled ? { singleRequestSubscribe: true } : undefined);
            try {
                const stream = frames(await fetch(`${hub.origin}${streamPath}`, { headers: callerHeaders }));
                connected = (await stream.next())!;
                const headers = { ...callerHeaders, 'content-type': 'application/json' };
                const body = { ...subscription, connectionId: connected.payload };
                const subscribe = await exchange(hub.port, `${streamPath}/subscribe`, 'POST', headers, JSON.stringify(body));
                result = (await stream.next())!;
                const stale = await exchange(hub.port, `${streamPath}/subscribe`, 'POST', headers, JSON.stringify({ ...body, revision: 2 }));
                const unsubscribe = await exchange(hub.port, `${streamPath}/unsubscribe`, 'POST', headers, JSON.stringify(body));
                statuses = [subscribe.status, stale.status, unsubscribe.status];
                await eventually(() => hub.observers === 0);
                calls = hub.calls;
                await stream.cancel();
            } finally { await hub.close(); }
        });

        it(`should ${enabled ? 'advertise the capability' : 'omit the capability'}`, () => {
            Object.hasOwn(connected, 'supportsSingleRequestSubscribe').should.equal(enabled);
        });
        it('should continue accepting the POST controls', () => { statuses.should.deep.equal([200, 200, 200]); });
        it('should send the subscribed result', () => { result.type.should.equal(HubFrameType.QueryResult); });
        it('should not rerun the query for a stale revision', () => { calls.should.equal(1); });
    });
}
