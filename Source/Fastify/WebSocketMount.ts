// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { TLSSocket } from 'node:tls';
import websocket from '@fastify/websocket';
import fastifyPlugin from 'fastify-plugin';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ObservableHandshakeTimeoutError, prepareObservableUpgrade, serveUpgradedSocket,
    withObservableHandshakeTimeout, observableLimits, localizeUpgrade, mergeUpgradeHeaders, mergeVary, nodeRequestTransport } from '@cratis/arc.core/hosting';
import type { NodeWebSocketLike } from '@cratis/arc.core/hosting';
import type { ArcServer, NativeRequestContext } from '@cratis/arc.core';

interface PreparedUpgrade {
    readonly request: Request;
    readonly native: NativeRequestContext;
    readonly resolved: NonNullable<Awaited<ReturnType<typeof prepareObservableUpgrade>>['resolved']>;
}

const mounts = new WeakMap<FastifyInstance, FastifyWebSocketBridge>();

/** Let Fastify hooks authenticate the request before the plugin upgrades a route. */
class FastifyWebSocketBridge {
    readonly #prepared = new WeakMap<FastifyRequest, PreparedUpgrade>();
    readonly #upgradeHeaders = new WeakMap<FastifyRequest['raw'], Headers>();
    readonly #sockets = new Set<{ close(): void; completion: Promise<void> }>();
    constructor(readonly server: ArcServer,
        readonly native?: (request: FastifyRequest) => NativeRequestContext | Promise<NativeRequestContext>,
        readonly prefix = '') {}

    async preValidation(request: FastifyRequest, reply: FastifyReply, path: string): Promise<void> {
        if (request.headers.upgrade?.toLowerCase() !== 'websocket') return;
        const raw = request.raw.url ?? '';
        const expected = `${this.prefix.replace(/\/$/, '')}${path}`;
        if (raw.split('?')[0] !== expected) { await reply.code(404).send(); return; }
        const url = new URL(raw, 'http://arc.invalid');
        if (url.origin !== 'http://arc.invalid' || url.pathname !== expected) {
            await reply.code(400).send();
            return;
        }
        let localized: Headers | undefined;
        const sendHeaders = (): void => localized?.forEach((value, key) => {
            reply.header(key, key === 'vary' ? mergeVary(String(reply.getHeader(key) ?? ''), value) : value);
        });
        try {
            const prepared = await withObservableHandshakeTimeout(async () => {
                const supplied = await this.native?.(request);
                const verified: NativeRequestContext = { ...nodeRequestTransport(request.raw), ...supplied,
                    secure: supplied?.secure ?? (request.raw.socket instanceof TLSSocket && request.raw.socket.encrypted === true),
                    remoteAddress: supplied?.remoteAddress ?? request.raw.socket.remoteAddress };
                const incoming = new Request(new URL(`${path}${url.search}`, 'http://arc.invalid'),
                    { headers: new Headers(request.headers as Record<string, string>) });
                localized = localizeUpgrade(this.server, incoming);
                const outcome = await prepareObservableUpgrade(this.server, incoming, verified);
                return { verified, incoming, outcome };
            }, observableLimits(this.server).handshakeTimeoutMs);
            if (prepared.outcome.status !== 101 || !prepared.outcome.resolved) {
                sendHeaders();
                await reply.code(prepared.outcome.status).send();
                return;
            }
            if (localized) this.#upgradeHeaders.set(request.raw, localized);
            this.#prepared.set(request, { request: prepared.incoming, native: prepared.verified,
                resolved: prepared.outcome.resolved });
        } catch (error) {
            if (!(error instanceof ObservableHandshakeTimeoutError))
                await this.server.options.logger?.(error, String(request.id));
            sendHeaders();
            await reply.code(error instanceof ObservableHandshakeTimeoutError ? 408 : 500).send();
        }
    }

    writeUpgradeHeaders(lines: string[], request: FastifyRequest['raw']): void {
        const localized = this.#upgradeHeaders.get(request);
        if (localized) mergeUpgradeHeaders(lines, localized);
    }

    handle(socket: NodeWebSocketLike, request: FastifyRequest): void {
        const prepared = this.#prepared.get(request);
        this.#prepared.delete(request);
        if (!prepared) {
            socket.close(1008, 'Upgrade not authorized');
            return;
        }
        const bridge = serveUpgradedSocket(this.server, socket, prepared.request, prepared.native, prepared.resolved);
        this.#sockets.add(bridge);
        const release = (): void => { this.#sockets.delete(bridge); bridge.close(); };
        void bridge.completion.then(release, release);
    }

    async dispose(): Promise<void> {
        const owned = [...this.#sockets];
        for (const socket of owned) socket.close();
        const outcomes = await Promise.allSettled(owned.map(socket => socket.completion));
        const failures = outcomes.filter(outcome => outcome.status === 'rejected').map(outcome => outcome.reason);
        if (failures.length) throw new AggregateError(failures, 'Fastify observable WebSocket cleanup failed');
    }
}

/** Register before the HTTP routes and before listen; onClose releases Arc-owned sockets and scopes. */
export function registerFastifyWebSockets(app: FastifyInstance, server: ArcServer,
    native?: (request: FastifyRequest) => NativeRequestContext | Promise<NativeRequestContext>, prefix = ''): () => Promise<void> {
    if (mounts.has(app)) throw new Error('Fastify observable WebSockets are already mounted');
    const mount = new FastifyWebSocketBridge(server, native, prefix);
    mounts.set(app, mount);
    const upgrades = new Set<import('node:net').Socket>();
    const onUpgrade = (request: import('node:http').IncomingMessage, socket: import('node:net').Socket): void => {
        // Only Arc upgrades belong to this mount; other plugins own their sockets.
        const path = request.url?.split('?')[0];
        if (!path || !server.endpoints.has(path.slice(prefix.replace(/\/$/, '').length)) ||
            !path.startsWith(prefix.replace(/\/$/, '') + '/')) return;
        upgrades.add(socket);
        const release = (): void => { upgrades.delete(socket); socket.off('error', onSocketError); };
        const onSocketError = (): void => { socket.destroy(); };
        socket.on('error', onSocketError);
        socket.once('close', release);
    };
    app.server.prependListener('upgrade', onUpgrade);
    app.register(fastifyPlugin(async instance => {
        if (!instance.hasRequestDecorator('ws'))
            await instance.register(websocket, { options: { maxPayload: observableLimits(server).inboundFrameBytes } });
    }));
    if (server.options.localization) app.after(() => {
        const headers = mount.writeUpgradeHeaders.bind(mount);
        app.websocketServer.on('headers', headers);
        app.addHook('onClose', async () => { app.websocketServer.off('headers', headers); });
    });
    // Fastify waits for the HTTP listener to close before onClose. Upgraded sockets
    // keep that listener alive, so drain them in preClose instead.
    app.addHook('preClose', async () => {
        app.server.off('upgrade', onUpgrade);
        const failures: unknown[] = [];
        try { await mount.dispose(); } catch (error) { failures.push(error); }
        for (const socket of upgrades) socket.destroy();
        if (failures.length) throw failures[0];
    });
    return () => mount.dispose();
}

export function fastifyWebSocketMount(app: FastifyInstance): FastifyWebSocketBridge | undefined { return mounts.get(app); }
