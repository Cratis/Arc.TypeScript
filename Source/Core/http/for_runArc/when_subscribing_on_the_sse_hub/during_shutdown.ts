// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { exchange } from '../given/a_node_host.js';
import { callerHeaders, sseHub, withSubscription } from '../given/an_sse_hub.js';

should();

describe('when subscribing on an SSE stream while the hub is shutting down', () => {
    let body: string;
    let calls: number;
    let logs: unknown[];

    beforeEach(async () => {
        const hub = await sseHub({ singleRequestSubscribe: true });
        try {
            hub.arc.services.addShutdownParticipant({ stop: () => {}, drain: async () => {
                ({ body } = await exchange(hub.port, withSubscription(), 'GET', callerHeaders));
            } });
            await hub.arc.dispose();
            ({ calls, logs } = hub);
        } finally { await hub.close(); }
    });

    it('should close the response without an error message', () => { body.should.equal(''); });
    it('should not run the query', () => { calls.should.equal(0); });
    it('should not log a startup failure', () => { logs.should.have.length(0); });
});
