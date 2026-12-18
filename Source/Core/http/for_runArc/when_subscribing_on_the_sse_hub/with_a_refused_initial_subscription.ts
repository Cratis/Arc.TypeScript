// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { should } from 'vitest';
import { exchange } from '../given/a_node_host.js';
import { callerHeaders, encoded, sseHub, streamPath, subscription, withSubscription } from '../given/an_sse_hub.js';

should();

// A valid JSON request with one decoded byte in the final base64 quantum needs exactly two `=`.
const twoPadToken = encoded({ ...subscription, ignored: '  ' });

const refusals: { name: string; status: number; enabled?: boolean; path?: string; headers?: Record<string, string> }[] = [
    { name: 'single-request subscribe is off by default', status: 400, enabled: false },
    { name: 'an empty value', status: 400, path: withSubscription('') },
    { name: 'an invalid base64url token', status: 400, path: withSubscription('not+base64url') },
    { name: 'a token using one pad instead of two', status: 400, path: withSubscription(`${twoPadToken}=`) },
    { name: 'nonzero padding bits', status: 400, path: withSubscription(`${twoPadToken.slice(0, -1)}R==`) },
    { name: 'excess padding', status: 400, path: withSubscription(`${twoPadToken}===`) },
    { name: 'malformed JSON', status: 400, path: withSubscription(Buffer.from('{').toString('base64url')) },
    { name: 'an invalid revision', status: 400, path: withSubscription(encoded({ ...subscription, revision: 0 })) },
    { name: 'a missing query name', status: 400, path: withSubscription(encoded({ ...subscription, request: {} })) },
    { name: 'duplicate subscribe parameters', status: 400, path: `${streamPath}?subscribe=${encoded()}&subscribe=${encoded()}` },
    { name: 'more than 4 KiB encoded', status: 414, path: withSubscription('a'.repeat(4097)) },
    { name: 'an untrusted origin', status: 403, headers: { origin: 'https://untrusted.example' } },
    { name: 'an opaque origin', status: 403, headers: { origin: 'null' } },
    { name: 'an origin with a path', status: 403, headers: { origin: 'https://trusted.example/path' } },
    { name: 'multiple origins', status: 403, headers: { origin: 'https://trusted.example, https://untrusted.example' } },
    { name: 'cross-site without Origin', status: 403, headers: { 'sec-fetch-site': 'cross-site' } },
    { name: 'cross-site among multiple fetch-site values without Origin', status: 403, headers: { 'sec-fetch-site': 'same-site, CROSS-SITE' } },
    { name: 'an origin matching only forwarded headers', status: 403, headers: {
        origin: 'https://untrusted.example', 'x-forwarded-host': 'untrusted.example', 'x-forwarded-proto': 'https'
    } }
];

for (const { name, status, enabled = true, path = withSubscription(), headers = {} } of refusals) {
    describe(`when the initial subscription has ${name}`, () => {
        let responseStatus: number;
        let calls: number;
        let nativeCalls: number;

        beforeEach(async () => {
            const hub = await sseHub({ ...(enabled ? { singleRequestSubscribe: true } : {}), allowedOrigins: ['https://trusted.example'] });
            try {
                ({ status: responseStatus } = await exchange(hub.port, path, 'GET', { ...callerHeaders, ...headers }));
                ({ calls, nativeCalls } = hub);
            } finally { await hub.close(); }
        });

        it(`should respond with ${status}`, () => { responseStatus.should.equal(status); });
        it('should not run the query', () => { calls.should.equal(0); });
        it('should refuse the request before host authentication', () => { nativeCalls.should.equal(0); });
    });
}
