// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import type { HubFrame } from '../../../queries/observable/HubFrame.js';
import { HubFrameType } from '../../../queries/observable/HubFrameType.js';
import { callerHeaders, frames, sseHub, subscription, withSubscription } from '../given/an_sse_hub.js';

should();

for (const failure of ['handler', 'source'] as const) {
    describe(`when starting the initial SSE query fails in the ${failure}`, () => {
        let received: (HubFrameType | undefined)[];
        let logs: unknown[];

        beforeEach(async () => {
            const hub = await sseHub({ singleRequestSubscribe: true }, failure);
            try {
                const stream = frames(await fetch(`${hub.origin}${withSubscription()}`, { headers: callerHeaders }));
                const connected = await stream.next();
                const end: HubFrame | undefined = await stream.next();
                received = [connected?.type, end?.type];
                logs = hub.logs;
            } finally { await hub.close(); }
        });

        it('should close after Connected without an error frame', () => {
            received.should.deep.equal([HubFrameType.Connected, undefined]);
        });
        it('should report the error type', () => { logs.map(error => (error as Error).name).should.deep.equal(['RangeError']); });
        it('should not forward the argument in the error', () => {
            logs.map(error => (error as Error).stack).join('\n').should.not.contain(subscription.request.arguments.greeting);
        });
    });
}
