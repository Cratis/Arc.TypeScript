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
import { guardedHubOperation } from './guardedHubOperation.js';
import { callerIdentityNames, callerIdentityUnavailable } from '../callerIdentity.js';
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
const sseContentType = 'text/event-stream; charset=utf-8';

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
        if (options?.singleRequestSubscribe !== true) return new Response(null, { status: 400 });
        try {
            if (!await initialSseOriginAllowed(request, transport, options.allowedOrigins))
                return new Response(null, { status: 403 });
            const initial = readInitialSseSubscription(searchParams.getAll('subscribe'),
                payload => {
                    const guarded = guardedHubOperation(this.server, payload);
                    return guarded ? callerIdentityNames(guarded.callerIdentities) : undefined;
                });
            if (typeof initial === 'number') return new Response(null, { status: initial });
            if (this.stopping) return this.closedSse();
            return this.openSse(request, await resolveNative(), initial);
        } catch (error) {
            if (this.stopping) return this.closedSse();
            await this.logInitialFailure(error, correlation(request.headers.get(this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID')));
            return new Response(null, { status: 500 });
        }
    }

    private async openSse(request: Request, native?: NativeRequestContext, initial?: InitialSseSubscription): Promise<Response> {
        const correlationId = correlation(request.headers.get(this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID'));
        try {
            if (!initial && !await originAllowed(request.headers.get('origin'), request, native, this.server.options))
                return new Response(null, { status: 403 });
            if (initial && this.stopping) return this.closedSse();
            const guarded = initial ? guardedHubOperation(this.server, initial.request) : undefined;
            const identity = await resolveConnectionContext(this.server, request, native, false, guarded?.callerIdentities);
            if (initial && this.stopping) return this.closedSse();
            if (identity.authenticationFailed) return new Response(null, { status: 401 });
            if (initial) {
                // An unidentified caller is refused with 403 before the stream opens, whatever the payload (and before the tenant is
                // resolved); a malformed payload from an identified caller (or for another query) is still a 400.
                if (identity.forbidden) return new Response(null, { status: 403 });
                if (initial.unvalidated) return new Response(null, { status: 400 });
            }
            if (!this.canAdmit(identity.context))
                return new Response(null, { status: 503, headers: { 'retry-after': '1' } });
            const output = new SseHubTransport(this.server.observableLimits);
            const connection = new HubConnection(this.server, 'SSE', output, identity.context,
                this.server.options.query?.keepAliveIntervalMs ?? 30_000,
                () => { this.#connections.delete(connection.id); this.changed(); }, () => this.changed());
            this.#connections.set(connection.id, connection);
            this.changed();
            const headers = new Headers({
                'content-type': sseContentType, 'cache-control': 'no-cache',
                connection: 'keep-alive', 'x-accel-buffering': 'no',
                [this.server.options.correlationId?.httpHeader ?? 'X-Correlation-ID']: identity.context.correlationId
            });
            void this.startSse(connection, initial).catch(() => output.close());
            return new Response(output.body, { status: 200, headers });
        } catch (error) {
            if (initial && this.stopping) return this.closedSse();
            if (error instanceof RehearsalNotAllowed || error instanceof RehearsalMismatch) return error.toResponse();
            if (initial) await this.logInitialFailure(error, correlationId);
            else await this.server.options.logger?.(error, correlationId);
            return new Response(null, { status: 500 });
        }
    }

    private get stopping(): boolean { return this.#stopping || this.#disposed; }

    private closedSse(): Response {
        return new Response(null, { headers: { 'content-type': sseContentType } });
    }

    private async startSse(connection: HubConnection, initial?: InitialSseSubscription): Promise<void> {
        try {
            await connection.connect();
            if (!initial) return;
            if (this.stopping) { await connection.close(); return; }
            await connection.subscribe(initial.queryId, initial.revision, initial.request, error => {
                // Closing joins this runner, so do not await it from the startup failure callback.
                void this.failInitialSse(connection, error).catch(() => {});
            });
        } catch (error) {
            if (initial) await this.failInitialSse(connection, error);
            else {
                try { await this.server.options.logger?.(error, connection.context.correlationId); }
                finally { await connection.close(); }
            }
        }
    }

    private async failInitialSse(connection: HubConnection, error: unknown): Promise<void> {
        const shouldLog = !this.stopping && !connection.closed && !connection.context.signal.aborted;
        const closing = connection.close();
        try { if (shouldLog) await this.logInitialFailure(error, connection.context.correlationId); }
        finally { await closing; }
    }

    private async logInitialFailure(error: unknown, correlationId: string): Promise<void> {
        // Do not forward the original message, cause, stack or query arguments to the host logger.
        const failure = new Error('Initial SSE subscription failed');
        failure.name = error instanceof Error ? error.constructor.name : typeof error;
        await this.server.options.logger?.(failure, correlationId);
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
            // A query that reads the caller's identity validates its payload only for an identified caller.
            if (path === subscribePath && !guardedHubOperation(this.server, raw.request)) parseHubRequest(raw.request);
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
            const guarded = guardedHubOperation(this.server, raw.request);
            const refused = guarded !== undefined && callerIdentityUnavailable(guarded.callerIdentities, connection.context);
            const outcome = await connection.subscribe(queryId, revision, raw.request);
            // A caller-identity refusal is a 403, like the same refusal on every other HTTP path; ordinary ones stay 401.
            return new Response(null, { status: outcome === HubSubscriptionOutcome.Unauthorized ? (refused ? 403 : 401)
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
