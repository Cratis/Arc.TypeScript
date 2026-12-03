// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import WebSocket from 'ws';
import { z } from 'zod';
import { ArcServer, defineObservableQuery, uiLanguage } from '@cratis/arc.core';
import { cratisArc as expressArc } from '@cratis/arc.express';
import { cratisArc as fastifyArc } from '@cratis/arc.fastify';
import { cratisArc as honoArc, serveCratisArc } from '@cratis/arc.hono';

const loopback = '127.0.0.1';
const headers = { 'Accept-Language': 'en' };
const path = '/api/language?_cratisUiCulture=fr';

const hosts = {
    async Express(arc) {
        const app = express();
        app.use((_request, response, next) => { response.vary('Origin'); next(); });
        const middleware = expressArc(arc);
        app.use(middleware);
        const host = app.listen(0, loopback);
        await once(host, 'listening');
        middleware.injectWebSocket(host);
        return { url: `http://${loopback}:${host.address().port}`, close: () => middleware.close(host) };
    },
    async Fastify(arc) {
        const app = fastify();
        app.addHook('onRequest', async (_request, reply) => { reply.header('Vary', 'Origin'); });
        await app.register(fastifyArc, { arc, webSockets: true });
        const url = await app.listen({ host: loopback, port: 0 });
        return { url, close: () => app.close() };
    },
    async Hono(arc) {
        const app = new Hono();
        app.use(async (context, next) => { context.header('Vary', 'Origin'); await next(); });
        app.use(honoArc(arc));
        const host = await serveCratisArc(app, arc, { hostname: loopback, port: 0 });
        return { url: `http://${loopback}:${host.server.address().port}`, close: () => host.dispose() };
    }
};

async function sse(url) {
    const abort = new AbortController();
    try {
        const response = await fetch(url + path, { headers: { ...headers, Accept: 'text/event-stream' },
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]) });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Content-Language'), 'fr');
        assert.equal(response.headers.get('Vary'), 'Origin, Accept-Language');
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!buffer.includes('\n\n')) {
            const { done, value } = await reader.read();
            assert.equal(done, false);
            buffer += decoder.decode(value, { stream: true });
        }
        return JSON.parse(buffer.split('\n')[0].slice('data: '.length)).data;
    } finally { abort.abort(); }
}

async function websocket(url) {
    const client = new WebSocket(url.replace('http:', 'ws:') + path, { headers, handshakeTimeout: 3000 });
    try {
        const signal = AbortSignal.timeout(5000);
        const [[upgrade], [frame]] = await Promise.all([once(client, 'upgrade', { signal }), once(client, 'message', { signal })]);
        assert.equal(upgrade.headers['content-language'], 'fr');
        assert.equal(upgrade.headers.vary, 'Accept-Language');
        return JSON.parse(frame).data.data;
    } finally { client.terminate(); }
}

for (const [name, start] of Object.entries(hosts)) test(`${name} localizes observable SSE and WebSocket handshakes`, async () => {
    const arc = new ArcServer({ introspection: { enabled: false }, localization: { languages: ['en', 'fr'], default: 'en' }, observableQueries: [
        defineObservableQuery({ name: 'Language', schema: z.strictObject({ _cratisUiCulture: z.string().optional() }),
            async *observe(input) { yield { language: uiLanguage(), hintBound: Object.hasOwn(input, '_cratisUiCulture') }; } })
    ] });
    try {
        const host = await start(arc);
        try {
            const expected = { language: 'fr', hintBound: false };
            assert.deepEqual(await sse(host.url), expected);
            assert.deepEqual(await websocket(host.url), expected);
        } finally { await host.close(); }
    } finally { await arc.dispose(); }
});
