// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { randomUUID } from 'node:crypto';
import { isRegisteredEvent, hasEventType } from '@cratis/chronicle/events';
import { getSubjectPropertyName } from '@cratis/chronicle/compliance';
import type { AppendOptions, ConcurrencyScope, EventForEventSourceId } from '@cratis/chronicle/eventSequences';
import type { CommandContext, CommandResponseValueHandler } from '@cratis/arc.core';
import { acknowledgeCommandCommit } from '@cratis/arc.core/hosting';
import { checkResults, checkScheduledResults } from './ChronicleCommand.js';
import type { ChronicleStoreSource } from './ChronicleStores.js';
import { EventsWithConcurrencyScopes } from './EventsWithConcurrencyScopes.js';
import { EventsWithSchedules } from './EventsWithSchedules.js';
import { eventRoutingFor } from './eventRouting.js';
import { ChronicleUnitOfWork } from './ChronicleUnitOfWork.js';
import { EventSourceIdResponse } from './eventSourceIdResponse.js';
import { eventForEventSourceId, isRoutedEvent } from './eventForEventSourceId.js';
import { AggregateRootCommitResult } from './AggregateRootCommitResult.js';
import { waitForProjectionCompletion } from './waitForProjectionCompletion.js';
import { routeEntry } from './commandEventRouting.js';
import type { CommandEventRouting } from './commandEventRouting.js';
import { eventSourceReferenceFor } from './eventSourceDefinition.js';
import { assertEventSourcesSupported, resolveEventSourceRoute, validateEventSourceReference } from './eventSourceRoute.js';
import type { IEventStore } from '@cratis/chronicle';
import { chronicleIdentity } from './chronicleIdentity.js';
function eventLike(value: unknown): boolean {
    return typeof value === 'object' && value !== null && (isRoutedEvent(value) || hasEventType(value.constructor));
}
/** Consume only registered Chronicle events, leaving ordinary DTOs in the Arc response pipeline. */
export class ChronicleResponseHandler implements CommandResponseValueHandler {
    constructor(private readonly runtime: ChronicleStoreSource) {}
    canHandle(_context: CommandContext, value: unknown): boolean {
        if (isCommitOrEventBatch(value)) return true;
        if (Array.isArray(value)) return value.length === 0 || value.some(eventLike);
        return eventLike(value);
    }
    async handle(context: CommandContext, value: unknown) {
        assertAggregateUnstaged(value);
        const exact = value instanceof EventsWithConcurrencyScopes ? value : undefined;
        const scheduled = value instanceof EventsWithSchedules ? value : undefined;
        const values = collectValues(value, exact, scheduled);
        if (!values.length) return assertNothingScheduled(scheduled);
        const store = await this.runtime.getStore(context);
        assertRegistered(store, values);
        const sourceId = selectSourceId(context);
        const { route, subject, routing, immediateRouting, selectedId } = commandRouting(context, sourceId);
        const entries = values.map(item => routeImmediateEvent(item, selectedId, immediateRouting, subject));
        assertEventSourcesSupported(store, entries);
        const scopes = initialScopes(exact, value);
        if (isConcurrent(route)) {
            const batch = { entries, scopes, route, store, context };
            await Promise.all([...new Set(entries.map(entry => entry.eventSourceId))].map(id => ensureConcurrencyScope(id, batch)));
        }
        context.signal.throwIfAborted();
        const options = appendOptions(context, scopes);
        // The SDK supports string routing for schedules, not per-schedule event source definitions.
        const schedules = routedSchedules(scheduled, routing, subject);
        const unit = ChronicleUnitOfWork.active();
        if (unit) {
            unit.stage(store, context, entries, options, schedules);
            stageAggregate(value, entries);
            return;
        }
        // Schedules commit in the events' own transaction, so they are sent with the events in one append.
        const written = schedules.length > 0 ? await store.eventLog.appendManyWithSchedules(entries, schedules, options) : undefined;
        const results = written ? written.events : await store.eventLog.appendMany(entries, options);
        const outcome = commitOutcome(written, results, entries.length);
        if (!outcome) {
            acknowledgeCommandCommit(context);
            stageAggregate(value, entries);
            await waitForProjectionCompletion(results, this.runtime.options.completionTimeoutMs, context.signal);
        }
        return outcome;
    }
}

function assertNothingScheduled(scheduled: EventsWithSchedules | undefined): void {
    if (scheduled?.schedules.length) throw new Error('A command that schedules an event must also append one; use scheduleAppend on the event log to schedule alone');
}

function assertRegistered(store: IEventStore, values: unknown[]): void {
    if (!values.every(item => isRegisteredEvent(store, isRoutedEvent(item) ? item.event : item)))
        throw new Error('Every appended event must be registered in the selected Chronicle event store');
}

function selectSourceId(context: CommandContext): string {
    const responseId = context.response instanceof EventSourceIdResponse ? context.response.value : undefined;
    if (responseId !== undefined) context.response = responseId;
    const sourceId = responseId ?? context.key ?? randomUUID();
    if (!sourceId.trim()) throw new Error('A Chronicle event source id must not be empty');
    return sourceId;
}

function appendOptions(context: CommandContext, scopes: Record<string, ConcurrencyScope>): AppendOptions {
    return { correlationId: context.correlationId, ...(Object.keys(scopes).length ? { concurrencyScopes: scopes } : {}) };
}

function assertAggregateUnstaged(value: unknown): void {
    if (value instanceof AggregateRootCommitResult) value.aggregate.assertUnstaged(value);
}

function initialScopes(exact: EventsWithConcurrencyScopes | undefined, value: unknown): Record<string, ConcurrencyScope> {
    return { ...exact?.scopes, ...(value instanceof AggregateRootCommitResult ? value.scopes : {}) };
}

function routedSchedules(scheduled: EventsWithSchedules | undefined, routing: CommandEventRouting, subject: string | undefined) {
    return scheduled?.schedules.map(schedule => ({ ...schedule, ...routeReturnedEvent(schedule, routing, subject) })) ?? [];
}

function commitOutcome(written: Parameters<typeof checkScheduledResults>[0] | undefined, results: Parameters<typeof checkResults>[0], count: number) {
    return written ? checkScheduledResults(written, count) : checkResults(results, count);
}

function stageAggregate(value: unknown, entries: readonly unknown[]): void {
    if (value instanceof AggregateRootCommitResult) value.aggregate.stage(entries.length);
}

function isCommitOrEventBatch(value: unknown): boolean {
    return value instanceof AggregateRootCommitResult || value instanceof EventsWithConcurrencyScopes || value instanceof EventsWithSchedules;
}

function collectValues(value: unknown, exact: EventsWithConcurrencyScopes | undefined, scheduled: EventsWithSchedules | undefined): unknown[] {
    return value instanceof AggregateRootCommitResult ? value.events.map(eventForEventSourceId) :
        exact ? [...exact.events] : scheduled ? [...scheduled.events] : Array.isArray(value) ? [...value] : [value];
}

function commandRouting(context: CommandContext, sourceId: string) {
    const route = eventRoutingFor((context.command as object).constructor);
    const command = context.command as { getEventSourceId?: () => unknown; getEventStreamId?: () => string; getSubject?: () => unknown };
    const selectedId = sourceId;
    if (!selectedId?.trim()) throw new Error('The command provided an invalid event source id');
    const streamId = command.getEventStreamId?.() ?? route.eventStreamId;
    const subjectField = getSubjectPropertyName((context.command as object).constructor);
    const subject = chronicleIdentity(command.getSubject?.(), 'subject') ??
        (subjectField ? chronicleIdentity(Reflect.get(context.command as object, subjectField), 'subject') : undefined) ?? route.subject;
    const reference = eventSourceReferenceFor((context.command as object).constructor);
    if (reference) validateEventSourceReference(`Command ${(context.command as object).constructor.name}`, reference, route);
    const routing: CommandEventRouting = { legacy: route, streamId };
    const immediateRouting: CommandEventRouting = { ...routing, reference };
    return { route, subject, routing, immediateRouting, selectedId };
}

function isConcurrent(route: ReturnType<typeof eventRoutingFor>): boolean {
    return !!(route.concurrentSource || route.concurrentStreamType || route.concurrentStreamId);
}

interface ConcurrencyBatch {
    entries: EventForEventSourceId[];
    scopes: Record<string, ConcurrencyScope>;
    route: ReturnType<typeof eventRoutingFor>;
    store: IEventStore;
    context: CommandContext;
}

async function ensureConcurrencyScope(id: string, { entries, scopes, route, store, context }: ConcurrencyBatch): Promise<void> {
    if (scopes[id]) return;
    const sample = entries.find(entry => entry.eventSourceId === id)!;
    const effective = effectiveRouting(store, sample, context);
    const source = route.concurrentSource ? effective.eventSourceType : undefined;
    const type = route.concurrentStreamType ? effective.eventStreamType : undefined;
    const stream = route.concurrentStreamId ? sample.eventStreamId : undefined;
    scopes[id] = { sequenceNumber: (await store.eventLog.getTailSequenceNumber(id, source, type, stream)).value,
        eventSourceId: true, eventSourceType: source, eventStreamType: type, eventStreamId: stream };
}

/** Prepare an immediate entry, including the event source ID fallback for its subject. */
function routeImmediateEvent(item: unknown, eventSourceId: string, routing: CommandEventRouting, subject: string | undefined): EventForEventSourceId {
    const original: EventForEventSourceId = isRoutedEvent(item) ? item : { eventSourceId, event: item as object };
    if (typeof original.eventSourceId !== 'string' || !original.eventSourceId.trim())
        throw new Error('Every appended event must have a nonempty event source id');
    const routed = routeReturnedEvent(original, routing, subject);
    return { eventSourceId: original.eventSourceId, event: original.event, ...routed,
        subject: routed.subject ?? original.eventSourceId, tags: original.tags, occurred: original.occurred };
}

/** Apply command defaults, leaving an unset subject for the append path to default. */
function routeReturnedEvent(event: EventForEventSourceId, routing: CommandEventRouting, commandSubject: string | undefined) {
    const subject = event.subject ?? commandSubject;
    return { ...routeEntry(event, routing), ...(subject === undefined ? {} : { subject }) };
}

/** The source and stream type an entry is stored under, resolving a definition through the store. */
function effectiveRouting(store: IEventStore, entry: EventForEventSourceId, context: CommandContext):
    { eventSourceType?: string; eventStreamType?: string } {
    if (entry.eventSource === undefined) return { eventSourceType: entry.eventSourceType, eventStreamType: entry.eventStreamType };
    const resolved = resolveEventSourceRoute(store, `Command ${(context.command as object).constructor.name}`,
        { source: entry.eventSource, stream: entry.eventStream ?? entry.eventStreamType });
    return { eventSourceType: resolved.name, eventStreamType: resolved.stream };
}
