// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer } from '../../../../ArcServer.js';
import { defineObservableQuery } from '../../defineObservableQuery.js';
import { directWebSocket } from '../../directWebSocket.js';
import type { WebSocketTransport } from '../../WebSocketTransport.js';

describe('when the expected rehearsal differs and the direct socket connection opens', () => {
    let server: ArcServer;
    let closes: [number | undefined, string | undefined][];
    let sent: unknown[];

    beforeEach(async () => {
        closes = [];
        sent = [];
        const controller = new AbortController();
        server = new ArcServer({ observableQueries: [defineObservableQuery({
            name: 'Pending', schema: z.object({}), observe: () => (async function* () {})()
        })] });
        const transport = {
            signal: controller.signal,
            send: async (frame: unknown) => { sent.push(frame); },
            close: (code?: number, reason?: string) => { closes.push([code, reason]); controller.abort(); },
            async *[Symbol.asyncIterator]() { yield* []; }
        } as unknown as WebSocketTransport;
        await directWebSocket(server, new Request('http://arc.invalid/api/pending',
            { headers: { 'x-cratis-expected-rehearsal': 'staging' } }), transport);
    });

    afterEach(async () => { await server.dispose(); });

    it('should close with a rehearsal mismatch', () => closes[0]!.should.deep.equal([1008, 'Rehearsal mismatch']));
    it('should not report the caller as unauthorized', () => sent.should.be.empty);
});
