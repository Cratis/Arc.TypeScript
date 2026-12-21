// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { HubFrameType } from '../../../queries/observable/HubFrameType.js';
import { callerHeaders, frames, sseHub, subscription, withSubscription } from '../given/an_sse_hub.js';

should();

const padded = Buffer.from(JSON.stringify({ ...subscription, ignored: '  ' })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

for (const { name, headers } of [
    { name: 'a configured cross-origin frontend', headers: { origin: 'https://trusted.example', 'sec-fetch-site': 'cross-site' } },
    { name: 'same-site without Origin', headers: { 'sec-fetch-site': 'same-site' } },
    { name: 'same-origin without Origin', headers: { 'sec-fetch-site': 'same-origin' } },
    { name: 'no Origin or fetch metadata', headers: {} }
] as const) {
    describe(`when subscribing on the SSE GET with ${name}`, () => {
        let result: HubFrameType | undefined;

        beforeEach(async () => {
            const hub = await sseHub({ singleRequestSubscribe: true, allowedOrigins: ['https://trusted.example'] });
            try {
                const stream = frames(await fetch(`${hub.origin}${withSubscription(padded)}`, { headers: { ...callerHeaders, ...headers } }));
                await stream.next();
                result = (await stream.next())?.type;
                await stream.cancel();
            } finally { await hub.close(); }
        });

        it('should accept the initial subscription with standard padding', () => { result!.should.equal(HubFrameType.QueryResult); });
    });
}
