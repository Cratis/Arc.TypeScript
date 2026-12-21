// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { Hono } from 'hono';
import { z } from 'zod';
import { ArcServer, CurrentValueSubject, defineObservableQuery } from '@cratis/arc.core';
import { cratisArc } from '../index.js';
import { given } from '../given.js';

should();

class a_hono_sse_subscription {
    readonly arc = new ArcServer({ query: { singleRequestSubscribe: true, keepAliveIntervalMs: 0 },
        observableQueries: [defineObservableQuery({ name: 'Greeting', schema: z.object({}), observe: () => CurrentValueSubject.of('hi') })] });
    readonly app = new Hono();
    readonly subscribe = Buffer.from(JSON.stringify({ queryId: 'greeting', request: { queryName: 'Greeting' } })).toString('base64url');

    constructor() { this.app.use('/v1/*', cratisArc(this.arc)); }
}

describe('when subscribing on the SSE GET through Hono middleware', given(a_hono_sse_subscription, context => {
    let received: string[];

    beforeEach(async () => {
        const origin = 'https://trusted.example';
        const response = await context.app.request(`${origin}/v1/.cratis/queries/sse?subscribe=${context.subscribe}`, { headers: { origin } });
        const reader = response.body!.getReader();
        try {
            const decoder = new TextDecoder();
            received = [];
            while (received.length < 2) {
                const { done, value } = await reader.read();
                if (done) break;
                received.push((JSON.parse(decoder.decode(value).slice(6)) as { type: string }).type);
            }
        } finally { await reader.cancel(); }
    });

    afterEach(async () => { await context.arc.dispose(); });
    it('should accept the public same-origin URL and subscribe without POST', () => { received.should.deep.equal(['Connected', 'QueryResult']); });
}));
