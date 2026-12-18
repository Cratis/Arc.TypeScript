// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer } from '../../../ArcServer.js';
import type { ArcOptions } from '../../../ArcOptions.js';
import { CurrentValueSubject } from '../../../queries/observable/CurrentValueSubject.js';
import { defineObservableQuery } from '../../../queries/observable/defineObservableQuery.js';
import type { HubFrame } from '../../../queries/observable/HubFrame.js';
import { runArc } from '../../runArc.js';
import { portOf } from './a_node_host.js';

export const streamPath = '/.cratis/queries/sse';
export const subscription = { queryId: 'greeting', revision: 3, connectionId: 'chosen-by-client',
    request: { queryName: 'Greeting', arguments: { greeting: 'Hej, världen' } } };

export const encoded = (body: unknown = subscription): string => Buffer.from(JSON.stringify(body)).toString('base64url');
export const withSubscription = (token = encoded()): string => `${streamPath}?subscribe=${encodeURIComponent(token)}`;

export async function sseHub(query?: ArcOptions['query'], startupFailure?: 'handler' | 'source') {
    let calls = 0;
    let observers = 0;
    let nativeCalls = 0;
    const logs: unknown[] = [];
    const arc = new ArcServer({ query: { keepAliveIntervalMs: 0, ...query }, nativePrincipal: true,
        logger: error => { logs.push(error); },
        observableQueries: [defineObservableQuery({
            name: 'Greeting', schema: z.object({ greeting: z.string() }), authorization: { roles: ['reader'] },
            observe: ({ greeting }, context) => {
                calls++;
                if (startupFailure === 'handler') throw new RangeError(greeting);
                const values = CurrentValueSubject.of({ greeting, caller: context.principal?.id, tenant: context.tenantId });
                return { subscribe: (observer: Parameters<typeof values.subscribe>[0]) => {
                    if (startupFailure === 'source') throw new RangeError(greeting);
                    observers++;
                    const active = values.subscribe(observer);
                    return { unsubscribe: () => { observers--; active.unsubscribe(); } };
                } };
            }
        })] });
    const host = await runArc(arc, { port: 0, native: request => {
        nativeCalls++;
        return request.headers.cookie === 'session=alice'
            ? { principal: { id: 'alice', isAuthenticated: true, roles: ['reader'] } } : {};
    } });
    const port = portOf(host.server);
    const origin = `http://127.0.0.1:${port}`;
    return { arc, host, port, origin, logs, get calls() { return calls; }, get observers() { return observers; },
        get nativeCalls() { return nativeCalls; }, close: () => host.shutdown() };
}

export const callerHeaders = { cookie: 'session=alice', 'x-cratis-tenant-id': 'north' };

export function frames(response: Response) {
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '';
    return { cancel: () => reader.cancel(), async next(): Promise<HubFrame | undefined> {
        while (!pending.includes('\n\n')) {
            const chunk = await reader.read();
            if (chunk.done) return undefined;
            pending += chunk.value;
        }
        const end = pending.indexOf('\n\n');
        const frame = JSON.parse(pending.slice(6, end)) as HubFrame;
        pending = pending.slice(end + 2);
        return frame;
    } };
}
