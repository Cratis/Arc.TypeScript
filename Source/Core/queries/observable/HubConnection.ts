// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { utf8Bytes } from '../../http/utf8Bytes.js';
import type { ArcServer } from '../../ArcServer.js';
import { BadRequest } from '../../http/BadRequest.js';
import type { ExecutionContext } from '../../execution/ExecutionContext.js';
import { HubFrameType } from './HubFrameType.js';
import { HubKeepAlive } from './HubKeepAlive.js';
import type { HubSubscription } from './HubSubscription.js';
import { HubSubscriptionOutcome } from './HubSubscriptionOutcome.js';
import { HubSubscriptionRunner } from './HubSubscriptionRunner.js';
import type { HubTransport } from './HubTransport.js';
import { ObservableTransfer } from './ObservableTransfer.js';
import { guardedHubOperation } from './guardedHubOperation.js';
import { callerIdentityNames, callerIdentityUnavailable } from '../callerIdentity.js';
import type { HubRequest } from './HubRequest.js';
import { parseHubRequest } from './parseHubRequest.js';
import { parseHubQueryId, parseHubRevision } from './parseHubControl.js';
import { SubscriptionRevisions } from './SubscriptionRevisions.js';
import { observableCallerKey } from './observableCallerKey.js';
import { clonePrincipal } from './clonePrincipal.js';
import { recordObservableCleanupFailure } from './observableCleanupFailures.js';

/** Owns bounded, revision-aware subscriptions on one physical WS or SSE connection. */
export class HubConnection {
    readonly id = crypto.randomUUID();
    readonly establishedAt = new Date().toISOString();
    readonly #states: SubscriptionRevisions;
    readonly #subscriptions = new Map<string, HubSubscription>();
    readonly #context: ExecutionContext;
    readonly ownerKey: string;
    readonly #keepAlive: HubKeepAlive;
    #closing: Promise<void> | undefined;
    #transportClosing: Promise<void> | undefined;
    #delivery: Promise<void> | undefined;
    #released = false;
    #closingSubscriptions: readonly HubSubscription[] = [];

    constructor(
        readonly server: ArcServer,
        readonly protocol: 'WebSocket' | 'SSE',
        readonly output: HubTransport,
        context: ExecutionContext,
        readonly intervalMs: number,
        readonly onClose: () => void,
        readonly onChange: () => void
    ) {
        this.ownerKey = observableCallerKey(context);
        this.#context = Object.freeze({ ...context, connectionId: this.id,
            principal: clonePrincipal(context.principal), signal: AbortSignal.any([context.signal, output.signal]) });
        this.#states = new SubscriptionRevisions(server.observableLimits.tombstones);
        this.#keepAlive = new HubKeepAlive(output, intervalMs, () => { void this.close().catch(() => {}); });
        output.signal.addEventListener('abort', () => { void this.close().catch(() => {}); }, { once: true });
    }

    get context(): ExecutionContext { return this.#context; }
    get subscriptionCount(): number { return this.#states.activeCount; }
    get subscriptions(): readonly HubSubscription[] { return [...this.#subscriptions.values()]; }
    get closed(): boolean { return this.#closing !== undefined || this.#transportClosing !== undefined; }

    /** Advertise revisions promptly, including when a WS client sent a legacy Subscribe on open. */
    async connect(): Promise<void> {
        const singleRequestSubscribe = this.protocol === 'SSE' && this.server.options.query?.singleRequestSubscribe === true;
        await this.output.send({ type: HubFrameType.Connected, payload: this.id,
            keepAliveIntervalMs: this.intervalMs, supportsSubscriptionRevisions: true,
            ...(singleRequestSubscribe ? { supportsSingleRequestSubscribe: true } : {}) });
        this.#keepAlive.start();
    }

    /** Process a bounded WS control frame without letting one slow producer block later revisions. */
    async accept(raw: string): Promise<void> {
        try {
            if (utf8Bytes(raw) > this.server.observableLimits.inboundFrameBytes) throw new BadRequest();
            const frame: unknown = JSON.parse(raw);
            if (!frame || typeof frame !== 'object' || Array.isArray(frame)) throw new BadRequest();
            const message = frame as Record<string, unknown>;
            if (message.type === HubFrameType.Ping) {
                if (typeof message.timestamp === 'number' && Number.isSafeInteger(message.timestamp))
                    await this.output.send({ type: HubFrameType.Pong, timestamp: message.timestamp });
                return;
            }
            if (message.type === HubFrameType.Pong) return;
            if (message.type !== HubFrameType.Subscribe && message.type !== HubFrameType.Unsubscribe) throw new BadRequest();
            const queryId = parseHubQueryId(message.queryId);
            const revision = parseHubRevision(message);
            if (message.type === HubFrameType.Unsubscribe) {
                void this.unsubscribe(queryId, revision).catch(() => this.close()).catch(() => {});
                return;
            }
            void this.subscribe(queryId, revision, message.payload).catch(() => this.close()).catch(() => {});
        } catch {
            if (!this.closed) await this.output.send({ type: HubFrameType.Error, payload: 'Malformed query control' });
        }
    }

    /** A POST may await admission to distinguish unauthorized from accepted SSE subscriptions. */
    subscribe(queryId: string, revision: number | undefined, payload: unknown,
        onStartupFailure?: (error: unknown) => void): Promise<HubSubscriptionOutcome> {
        if (this.closed) return Promise.resolve(HubSubscriptionOutcome.Stale);
        parseHubQueryId(queryId);
        // An unidentified caller is refused before the payload is validated; a malformed value must not turn that into a 400.
        const guarded = guardedHubOperation(this.server, payload);
        const refused = guarded !== undefined && callerIdentityUnavailable(guarded.callerIdentities, this.#context);
        const request: HubRequest = refused ? { queryName: (payload as HubRequest).queryName }
            : parseHubRequest(payload, callerIdentityNames(guarded?.callerIdentities));
        const previous = this.#subscriptions.get(queryId);
        if (!previous && this.#states.activeCount >= this.server.observableLimits.hubSubscriptionsPerConnection) {
            return this.output.send({ type: HubFrameType.Error, queryId,
                ...(revision === undefined ? {} : { revision }), payload: 'Connection subscription limit reached' })
                .then(() => HubSubscriptionOutcome.Limited);
        }
        if (!this.replace(queryId, revision, JSON.stringify(request)))
            return Promise.resolve(HubSubscriptionOutcome.Stale);
        const subscription: HubSubscription = { queryId, queryName: request.queryName,
            connectedAt: new Date().toISOString(), revision, transfer: new ObservableTransfer(request.transferMode),
            controller: new AbortController() };
        this.#subscriptions.set(queryId, subscription);
        this.onChange();
        const current = (): boolean => !this.closed && !this.output.signal.aborted &&
            this.#subscriptions.get(queryId) === subscription && this.#states.isActive(queryId, revision);
        const completed = (): void => {
            if (this.#subscriptions.get(queryId) !== subscription) return;
            this.#subscriptions.delete(queryId);
            this.#states.complete(queryId, revision);
            this.onChange();
        };
        const subscriptionContext = Object.freeze({ ...this.#context,
            signal: AbortSignal.any([this.#context.signal, subscription.controller.signal]) });
        const runner = new HubSubscriptionRunner(this.server, subscriptionContext, this.output, subscription,
            request, current, completed, this.onChange);
        const admission = runner.admit(onStartupFailure);
        subscription.admission = admission;
        return admission;
    }

    /** Refuse a hub POST from the connection owner without starting a query. */
    async refuse(queryId: string, revision: number | undefined, payload: unknown): Promise<HubSubscriptionOutcome> {
        if (this.closed) return HubSubscriptionOutcome.Stale;
        const requestKey = JSON.stringify({ queryName: (payload as HubRequest).queryName });
        if (!this.replace(queryId, revision, requestKey)) return HubSubscriptionOutcome.Stale;
        this.#states.complete(queryId, revision);
        this.onChange();
        await this.output.send({ type: HubFrameType.Unauthorized, queryId, ...(revision === undefined ? {} : { revision }) });
        return HubSubscriptionOutcome.Unauthorized;
    }

    private replace(queryId: string, revision: number | undefined, requestKey: string): boolean {
        if (!this.#states.subscribe(queryId, revision, requestKey)) return false;
        const previous = this.#subscriptions.get(queryId);
        if (previous) {
            this.#subscriptions.delete(queryId);
            previous.controller.abort();
            void previous.session?.close().catch(error => this.recordCleanupFailure(previous, error));
        }
        return true;
    }

    async unsubscribe(queryId: string, revision?: number): Promise<void> {
        if (!this.#states.unsubscribe(parseHubQueryId(queryId), revision)) return;
        const current = this.#subscriptions.get(queryId);
        this.#subscriptions.delete(queryId);
        this.onChange();
        if (current) {
            current.controller.abort();
            try { await current.session?.close(); }
            catch (error) { await this.recordCleanupFailure(current, error); }
        }
    }

    private async recordCleanupFailure(subscription: HubSubscription, error: unknown): Promise<void> {
        if (!recordObservableCleanupFailure(this.server, subscription)) return;
        try { await this.server.options.logger?.(error, this.#context.correlationId); }
        catch { /* Cleanup was already recorded; a failing logger must not orphan the connection. */ }
    }

    /** @internal Stop keepalives, output and admission without joining delivery. */
    releaseTransport(): Promise<void> {
        if (this.#transportClosing) return this.#transportClosing;
        // An uncoordinated close already owns output and subscriptions; the work phase joins it.
        if (this.#closing) return Promise.resolve();
        this.#keepAlive.stop();
        this.#closingSubscriptions = [...this.#subscriptions.values()];
        this.#subscriptions.clear();
        for (const subscription of this.#closingSubscriptions) subscription.controller.abort();
        let resolve!: () => void;
        let reject!: (error: unknown) => void;
        this.#transportClosing = new Promise<void>((done, failed) => { resolve = done; reject = failed; });
        void this.#transportClosing.catch(() => {});
        try { this.output.close(); resolve(); }
        catch (error) { reject(error); }
        this.onChange();
        return this.#transportClosing;
    }

    /** @internal Join every admitted subscription after the participants drain. */
    joinDelivery(): Promise<void> {
        if (this.#delivery) return this.#delivery;
        if (this.#closing && !this.#transportClosing) return this.#delivery = this.#closing;
        this.releaseTransport();
        this.#delivery = (async () => {
            try {
                const outcomes = await Promise.allSettled(this.#closingSubscriptions.map(async subscription => {
                    try {
                        await subscription.session?.close();
                        await subscription.admission;
                        await subscription.delivery;
                    } catch (error) { await this.recordCleanupFailure(subscription, error); }
                }));
                const failures = outcomes.filter(outcome => outcome.status === 'rejected').map(outcome => outcome.reason);
                if (failures.length === 1) throw failures[0];
                if (failures.length) throw new AggregateError(failures, 'Observable hub shutdown failed');
            } finally { this.releaseConnection(); }
        })();
        void this.#delivery.catch(() => {});
        return this.#delivery;
    }

    /** The original close, used whenever no shutdown transaction released this connection first. */
    private closeUncoordinated(): Promise<void> {
        this.#keepAlive.stop();
        this.#closing = Promise.resolve().then(async () => {
            this.output.close();
            const errors: unknown[] = [];
            const active = [...this.#subscriptions.values()];
            this.#subscriptions.clear();
            for (const subscription of active) subscription.controller.abort();
            const joined = Promise.allSettled(active.map(async subscription => {
                try {
                    await subscription.session?.close();
                    await subscription.admission;
                    await subscription.delivery;
                } catch (error) { await this.recordCleanupFailure(subscription, error); }
            }));
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                const results = await Promise.race([
                    joined,
                    new Promise<never>((_, reject) => {
                        timer = setTimeout(() => reject(new Error('Observable hub shutdown timed out')),
                            this.server.observableLimits.shutdownTimeoutMs);
                    })
                ]);
                for (const result of results) if (result.status === 'rejected') errors.push(result.reason);
            } catch (error) { errors.push(error); }
            finally { if (timer) clearTimeout(timer); }
            this.#released = true;
            this.onClose();
            this.onChange();
            if (errors.length === 1) throw errors[0];
            if (errors.length) throw new AggregateError(errors, 'Observable hub shutdown failed');
        });
        return this.#closing;
    }

    private releaseConnection(): void {
        if (this.#released) return;
        this.#released = true;
        this.onClose();
        this.onChange();
    }

    close(): Promise<void> {
        if (this.#closing) return this.#closing;
        if (!this.#transportClosing) return this.closeUncoordinated();
        const transport = this.releaseTransport();
        const delivery = this.joinDelivery();
        this.#closing = (async () => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const deadline = new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error('Observable hub shutdown timed out')),
                    this.server.observableLimits.shutdownTimeoutMs);
            });
            let outcomes: PromiseSettledResult<void>[];
            try { outcomes = await Promise.race([Promise.allSettled([transport, delivery]), deadline]); }
            finally {
                if (timer) clearTimeout(timer);
                // Release the hub admission slot once the deadline settles, even when delivery is still pending.
                this.releaseConnection();
            }
            const failures = outcomes.filter(outcome => outcome.status === 'rejected').map(outcome => outcome.reason);
            if (failures.length === 1) throw failures[0];
            if (failures.length) throw new AggregateError(failures, 'Observable hub shutdown failed');
        })();
        void this.#closing.catch(() => {});
        return this.#closing;
    }
}
