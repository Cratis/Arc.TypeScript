// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { HubFrameType } from '../../../queries/observable/HubFrameType.js';
import { frames, sseHub, withSubscription } from '../given/an_sse_hub.js';

should();

describe('when the SSE stream caller cannot run the initial query', () => {
    let types: (HubFrameType | undefined)[];
    let calls: number;

    beforeEach(async () => {
        const hub = await sseHub({ singleRequestSubscribe: true });
        try {
            const stream = frames(await fetch(`${hub.origin}${withSubscription()}`));
            types = [(await stream.next())?.type, (await stream.next())?.type];
            calls = hub.calls;
            await stream.cancel();
        } finally { await hub.close(); }
    });

    it('should send Connected before Unauthorized', () => { types.should.deep.equal([HubFrameType.Connected, HubFrameType.Unauthorized]); });
    it('should not run the query', () => { calls.should.equal(0); });
});
