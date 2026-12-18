// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ArcServer } from '../../ArcServer.js';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import { CurrentValueSubject } from './CurrentValueSubject.js';
import type { ObservableSource } from './ObservableSource.js';
import { buildQueryHealth } from './buildQueryHealth.js';
import { FilteredHealthSource } from './FilteredHealthSource.js';
import type { QueryHealthSnapshot } from './QueryHealthSnapshot.js';
import { observableCallerKey } from './observableCallerKey.js';
import { originAllowed } from './originAllowed.js';
import { BadRequest } from '../../http/BadRequest.js';
import { body } from '../../http/body.js';
import type { NativeRequestContext } from '../../http/NativeRequestContext.js';
import type { NativeRequestTransport } from '../../http/NativeRequestTransport.js';
import type { InitialSseSubscription } from './InitialSseSubscription.js';
import { readInitialSseSubscription } from './readInitialSseSubscription.js';
import { initialSseOriginAllowed } from './initialSseOriginAllowed.js';
import { parseHubQueryId, parseHubRevision } from './parseHubControl.js';
import { HubConnection } from './HubConnection.js';
import { HubSubscriptionOutcome } from './HubSubscriptionOutcome.js';
import { parseHubRequest } from './parseHubRequest.js';
import { resolveConnectionContext } from './resolveConnectionContext.js';
import { RehearsalNotAllowed } from '../../rehearsals/RehearsalNotAllowed.js';
import { RehearsalMismatch } from '../../rehearsals/RehearsalMismatch.js';
import type { ResolvedConnectionContext } from './ResolvedConnectionContext.js';
import { correlation } from '../../execution/correlation.js';
import { SseHubTransport } from './SseHubTransport.js';
import type { ObservableSocket } from './ObservableSocket.js';
import type { ShutdownTransaction } from '../../dependencyInjection/ShutdownTransaction.js';

const ssePath = '/.cratis/queries/sse';
const subscribePath = `${ssePath}/subscribe`;
const unsubscribePath = `${ssePath}/unsubscribe`;

/** Owns connection IDs and caller-bound control; query execution stays in per-subscription sessions. */
export class ObservableQueryHub {
    readonly #connections = new Map<string, HubConnection>();
    readonly #healthChanged = new CurrentValueSubject(0);
    #healthVersion = 0;
    #disposed = false;
    #stopping = false;

    constructor(readonly server: ArcServer) {}

    get connections(): readonly HubConnection[] { return [...this.#connections.values()]; }

    canAdmit(context: ExecutionContext): boolean {
        if (this.#disposed || this.#stopping || this.#connections.size >= this.server.observableLimits.hubConnections) return false;
        const key = observableCallerKey(context);
        return this.connections.filter(connection => connection.ownerKey === key).length <
            this.server.observableLimits.hubConnectionsPerCaller;
    }

    /** Health has a current value and emits only this authenticated caller's connections. */
    observeHealth(caller: ExecutionContext): ObservableSource<QueryHealthSnapshot> {
        return new FilteredHealthSource(this.#healthChanged, () => buildQueryHealth(this.connections, caller));
    }

    private changed(): void {
        if (this.#disposed) return;
        this.#healthChanged.next(++this.#healthVersion);
    }

    /** One physical upgraded socket may carry many revision-aware subscriptions. */
    async webSocket(request: Request, output: ObservableSocket, native?: NativeRequestContext,
        resolved?: ResolvedConnectionContext): Promise<void> {
        let connection: HubConnection | undefined;
        let correlationId = resolved?.context.correlationId ??
            correlation(request.headers.get(this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID'));
        try {
            const identity = resolved ?? await resolveConnectionContext(this.server, request, native, true);
            correlationId = identity.context.correlationId;
            if (identity.authenticationFailed || !this.canAdmit(identity.context)) {
                output.close(identity.authenticationFailed ? 1008 : 1013,
                    identity.authenticationFailed ? 'Unauthorized' : 'Hub capacity reached');
                return;
            }
            connection = new HubConnection(this.server, 'WebSocket', output, identity.context,
                this.server.options.query?.keepAliveIntervalMs ?? 30_000,
                () => { this.#connections.delete(connection!.id); this.changed(); }, () => this.changed());
            this.#connections.set(connection.id, connection);
            this.changed();
            await connection.connect();
            for await (const raw of output) await connection.accept(raw);
        } catch (error) {
            if (error instanceof RehearsalNotAllowed || error instanceof RehearsalMismatch) {
                output.close(1008, error instanceof RehearsalMismatch ? 'Rehearsal mismatch' : 'Forbidden');
                return;
            }
            await this.server.options.logger?.(error, correlationId);
        } finally {
            if (connection) await connection.close();
            else output.close();
        }
    }

    /** SSE connections capture their caller so later control requests cannot cross identity boundaries. */
    async http(request: Request, native?: NativeRequestContext | (() => NativeRequestContext | Promise<NativeRequestContext>),
        transport?: NativeRequestTransport): Promise<Response> {
        const { pathname, searchParams } = new URL(request.url);
        const resolveNative = async () => typeof native === 'function' ? native() : native;
        if (pathname === ssePath) {
            if (request.method !== 'GET') return this.methodNotAllowed('GET');
            if (!searchParams.has('subscribe')) return this.openSse(request, await resolveNative());
            return this.openSseWithSubscription(request, searchParams, resolveNative,
                transport ?? (typeof native === 'function' ? undefined : native));
        }
        if (request.method !== 'POST') return this.methodNotAllowed('POST');
        if (pathname === subscribePath || pathname === unsubscribePath) return this.control(request, pathname, await resolveNative());
        return new Response(null, { status: 404 });
    }

    /** Reject new connections before participant drain; existing connections close during cleanup. */
    stopAdmission(): void { this.#stopping = true; }

    /** @internal Register transport and delivery as independent transaction phases. */
    coordinateShutdown(transaction: ShutdownTransaction): void {
        this.#disposed = true;
        this.stopAdmission();
        this.#healthChanged.complete();
        for (const connection of this.connections) {
            transaction.release(connection.releaseTransport());
            transaction.work(() => connection.joinDelivery());
        }
    }

    async dispose(): Promise<void> {
        if (this.#disposed) return;
        this.#disposed = true;
        this.#healthChanged.complete();
        const outcomes = await Promise.allSettled([...this.#connections.values()].map(connection => connection.close()));
        const failures = outcomes.filter(outcome => outcome.status === 'rejected').map(outcome => outcome.reason);
        if (failures.length) throw new AggregateError(failures, 'Observable hub shutdown failed');
    }

    private async openSseWithSubscription(request: Request, searchParams: URLSearchParams,
        resolveNative: () => Promise<NativeRequestContext | undefined>, transport?: NativeRequestTransport): Promise<Response> {
        const options = this.server.options.query;
        try {
            if (!await initialSseOriginAllowed(request, transport, options?.allowedOrigins))
                return new Response(null, { status: 403 });
            if (options?.singleRequestSubscribe !== true) return new Response(null, { status: 400 });
            const initial = readInitialSseSubscription(searchParams.getAll('subscribe'));
            if (typeof initial === 'number') return new Response(null, { status: initial });
            return this.openSse(request, await resolveNative(), initial);
        } catch (error) {
            await this.server.options.logger?.(error, correlation(request.headers.get(this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID')));
            return new Response(null, { status: 500 });
        }
    }

    private async openSse(request: Request, native?: NativeRequestContext, initial?: InitialSseSubscription): Promise<Response> {
        const correlationId = correlation(request.headers.get(this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID'));
        try {
            if (!initial && !await originAllowed(request.headers.get('origin'), request, native, this.server.options))
                return new Response(null, { status: 403 });
            const identity = await resolveConnectionContext(this.server, request, native);
            if (identity.authenticationFailed) return new Response(null, { status: 401 });
            if (!this.canAdmit(identity.context))
                return new Response(null, { status: 503, headers: { 'retry-after': '1' } });
            const output = new SseHubTransport(this.server.observableLimits);
            const connection = new HubConnection(this.server, 'SSE', output, identity.context,
                this.server.options.query?.keepAliveIntervalMs ?? 30_000,
                () => { this.#connections.delete(connection.id); this.changed(); }, () => this.changed());
            this.#connections.set(connection.id, connection);
            this.changed();
            const headers = new Headers({
                'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache',
                connection: 'keep-alive', 'x-accel-buffering': 'no',
                [this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID']: identity.context.correlationId
            });
            void connection.connect().then(() => initial && connection.subscribe(initial.queryId, initial.revision, initial.request))
                .catch(async error => {
                    try { await this.server.options.logger?.(error, identity.context.correlationId); }
                    finally { await connection.close(); }
                }).catch(() => output.close());
            return new Response(output.body, { status: 200, headers });
        } catch (error) {
            if (error instanceof RehearsalNotAllowed || error instanceof RehearsalMismatch) return error.toResponse();
            await this.server.options.logger?.(error, correlationId);
            return new Response(null, { status: 500 });
        }
    }

    private async control(request: Request, path: string, native?: NativeRequestContext): Promise<Response> {
        const correlationId = correlation(request.headers.get(this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID'));
        try {
            const contentType = request.headers.get('content-type');
            if (!contentType || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType))
                return new Response(null, { status: 415 });
            if (!await originAllowed(request.headers.get('origin'), request, native, this.server.options))
                return new Response(null, { status: 403 });
            const maximum = Math.min(this.server.options.hosting?.maxBodyBytes ?? 1024 * 1024,
                this.server.observableLimits.inboundFrameBytes);
            const payload = await body(request, maximum);
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new BadRequest();
            const raw = payload as Record<string, unknown>;
            if (typeof raw.connectionId !== 'string' || typeof raw.queryId !== 'string') throw new BadRequest();
            if (path === subscribePath) parseHubRequest(raw.request);
            const connection = this.#connections.get(raw.connectionId);
            const identity = await resolveConnectionContext(this.server, request, native);
            if (!connection || connection.protocol !== 'SSE' || connection.closed || identity.authenticationFailed ||
                !this.sameCaller(connection, identity.context))
                return new Response(null, { status: 404 });
            const revision = parseHubRevision(raw);
            const queryId = parseHubQueryId(raw.queryId);
            if (path === unsubscribePath) {
                await connection.unsubscribe(queryId, revision);
                return new Response(null, { status: 200 });
            }
            const outcome = await connection.subscribe(queryId, revision, raw.request);
            return new Response(null, { status: outcome === HubSubscriptionOutcome.Unauthorized ? 401
                : outcome === HubSubscriptionOutcome.Limited ? 503 : 200 });
        } catch (error) {
            if (error instanceof BadRequest) return new Response(null, { status: 400 });
            if (error instanceof RehearsalNotAllowed || error instanceof RehearsalMismatch) return error.toResponse();
            await this.server.options.logger?.(error, correlationId);
            return new Response(null, { status: 500 });
        }
    }

    private sameCaller(connection: HubConnection, caller: ExecutionContext): boolean {
        const owner = connection.context;
        if (owner.tenantId !== caller.tenantId || owner.rehearsal?.rehearsal?.name !== caller.rehearsal?.rehearsal?.name) return false;
        const ownerAuthenticated = owner.principal?.isAuthenticated === true;
        if (ownerAuthenticated !== (caller.principal?.isAuthenticated === true)) return false;
        if (ownerAuthenticated) return !!caller.principal?.id && owner.principal?.id === caller.principal.id;
        // Anonymous callers have no identity to distinguish them. Bind to the peer address when
        // the host supplies one; never treat a missing address as equivalent to a known address.
        return owner.remoteAddress === caller.remoteAddress;
    }

    private methodNotAllowed(allow: string): Response {
        return new Response(null, { status: 405, headers: { allow } });
    }
}
