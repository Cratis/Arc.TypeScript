// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { defineCommand, isOutcome, rejected, validation } from '@cratis/arc.core';
import { acknowledgeCommandCommit, inlineCommitClientResponse, isArcTuple, isCommandOperation, isCommandOperations } from '@cratis/arc.core/hosting';
import { hasEventType } from '@cratis/chronicle/events';
import type { CommandDefinition, ExecutionContext, Outcome, ValidationResult } from '@cratis/arc.core';
import type { AppendOptions, AppendResult, EventForEventSourceId } from '@cratis/chronicle/eventSequences';
import type { IEventStore } from '@cratis/chronicle';
import type { z } from 'zod';
import type { ChronicleCommandDefinition } from './ChronicleCommandDefinition.js';
import type { ChronicleProduced } from './ChronicleProduced.js';
import { waitForProjectionCompletion } from './waitForProjectionCompletion.js';
import { isRoutedEvent } from './eventForEventSourceId.js';
import { AggregateRootCommitResult } from './AggregateRootCommitResult.js';
import { routeEntry } from './commandEventRouting.js';
import { assertEventSourcesSupported, validateEventSourceReference } from './eventSourceRoute.js';
import { EventsWithConcurrencyScopes } from './EventsWithConcurrencyScopes.js';

function memberName(propertyName: string): string {
    if (/^[A-Z]{2}/.test(propertyName)) return propertyName;
    return propertyName[0]!.toLowerCase() + propertyName.slice(1);
}

function appendRejection(results: readonly AppendResult[]): ValidationResult[] {
    const seen = new Set<string>();
    const issues: ValidationResult[] = [];
    for (const result of results) {
        for (const violation of result.constraintViolations) {
            const key = JSON.stringify(['constraint', violation.constraintId, violation.message, Object.entries(violation.details).sort(([a], [b]) => a.localeCompare(b))]);
            if (seen.has(key)) continue;
            seen.add(key);
            const propertyName = violation.details.PropertyName;
            issues.push({ ...validation(violation.message || violation.constraintId || 'Chronicle constraint violated',
                propertyName ? [memberName(propertyName)] : [], 'constraintViolation', 3),
                reasonDetail: violation.constraintId });
        }
        const violation = result.concurrencyViolation;
        if (violation) {
            const state = { eventSourceId: violation.eventSourceId,
                expectedEventSequenceNumber: violation.expectedSequenceNumber.value.toString(),
                actualEventSequenceNumber: violation.actualSequenceNumber.value.toString() };
            const key = JSON.stringify(['concurrency', state]);
            if (seen.has(key)) continue;
            seen.add(key);
            issues.push({ ...validation('Concurrent modification prevented the append', [], 'concurrencyViolation', 3), state });
        }
    }
    return issues;
}

/** Fail closed for transport errors, missing/mixed acknowledgments and unknown outcomes. */
/**
 * Reads the result of an append that carried scheduled appends. A refused schedule refuses the whole append, so nothing was
 * appended or scheduled and the command is rejected like any other refusal.
 * @param written - What Chronicle answered.
 * @param expected - How many events were appended.
 * @returns A rejection, or `undefined` when everything was appended and scheduled.
 */
export function checkScheduledResults(
    written: { readonly events: readonly AppendResult[]; readonly errors: readonly string[]; readonly isSuccess: boolean },
    expected: number): Outcome<never> | undefined {
    const refusal = written.errors.find(error => error === 'SchedulesRefused' || error === 'SchedulesDelivering');
    if (refusal === 'SchedulesDelivering') {
        return rejected(validation('A schedule of this command is being delivered right now. Try again in a moment.', [], 'schedulesDelivering', 3));
    }
    if (refusal === 'SchedulesRefused') {
        const reasons = written.errors.filter(error => error !== 'SchedulesRefused').join(' ');
        return rejected(validation(`A schedule of this command was refused: ${reasons}`, [], 'schedulesRefused', 3));
    }
    return checkResults(written.events, expected);
}

export function checkResults(results: readonly AppendResult[], expected: number): Outcome<never> | undefined {
    if (results.some(result => typeof result.isSuccess !== 'boolean')) throw new Error('Chronicle returned an unknown append result');
    if (results.some(result => result.isSuccess && (result.constraintViolations.length || result.concurrencyViolation || result.errors.length))) {
        throw new Error('Chronicle returned contradictory append acknowledgment');
    }
    const accepted = results.filter(result => result.isSuccess && !result.constraintViolations.length && !result.concurrencyViolation && !result.errors.length).length;
    if (results.some(result => result.errors.length)) throw new Error('Chronicle reported an append error; persistence outcome may be partial');
    if (accepted > 0 && (accepted !== expected || results.length !== expected)) throw new Error('Chronicle reported a partial append; persisted events cannot be rolled back');
    if (results.length !== expected) throw new Error('Chronicle returned an incomplete append result');
    if (results.some(result => !result.isSuccess && !result.constraintViolations.length && !result.concurrencyViolation)) {
        throw new Error('Chronicle returned an unknown append result');
    }
    const violations = appendRejection(results);
    if (violations.length && accepted === 0) return rejected(...violations);
    if (accepted !== expected) throw new Error('Chronicle returned an unknown append result');
    return undefined;
}

function containsAppendValue(value: unknown, store: IEventStore, seen = new Set<object>()): boolean {
    if (typeof value !== 'object' || value === null || seen.has(value)) return false;
    seen.add(value);
    if (isCommandOperation(value) || isCommandOperations(value) ||
        value instanceof AggregateRootCommitResult || value instanceof EventsWithConcurrencyScopes) return true;
    if (isArcTuple(value)) return value.values.some(item => containsAppendValue(item, store, seen));
    if (isOutcome(value)) return value.kind === 'response' && containsAppendValue(value.value, store, seen);
    // ChronicleResponseHandler claims an empty array as an append response, so it is never a client value either.
    if (Array.isArray(value)) return value.length === 0 || value.some(item => containsAppendValue(item, store, seen));
    if (isRoutedEvent(value) ||
        (typeof Reflect.get(value, 'eventSourceId') === 'string' &&
            typeof Reflect.get(value, 'event') === 'object' && Reflect.get(value, 'event') !== null)) return true;
    // Ordinary object properties are client data, not values handed to response handlers.
    return hasEventType(value.constructor) || store.eventTypes.all.some(type => type === value.constructor);
}

export function defineChronicleCommand<S extends z.ZodType, T>(definition: ChronicleCommandDefinition<S, T>): CommandDefinition<S, T | undefined> {
    const { client, eventStore, namespaceForContext, produce, completionTimeoutMs, eventSource, ...command } = definition;
    if (eventSource) validateEventSourceReference(`Command ${definition.name}`, eventSource, {});
    if (!eventStore) throw new Error('A Chronicle event store is required');
    return defineCommand<S, T | undefined>({
        ...command,
        [inlineCommitClientResponse]: true,
        async handle(input, context, provided) {
            const produced = await produce(input, context, provided);
            context.signal.throwIfAborted();
            return appendProduced(produced, context);
        }
    });

    async function appendProduced(produced: ChronicleProduced<T>, context: ExecutionContext): Promise<T | undefined | Outcome<never>> {
        const namespace = namespaceForContext(context);
        if (!namespace) throw new Error('The Chronicle namespace resolver returned no namespace');
        if (!Array.isArray(produced.events)) throw new Error('A Chronicle command must produce an event list');
        const events = produced.events.map(snapshotEvent).map(entry => eventSource
            ? { ...entry, ...routeEntry(entry, { legacy: {}, reference: eventSource }) } : entry);
        const commandResponse = produced.response;
        if (events.length && isOutcome(commandResponse)) throw new Error('A Chronicle command cannot persist events and return an Arc outcome');
        if (!events.length) return commandResponse;
        const store = await client.getEventStore(eventStore, namespace);
        for (const entry of events) {
            if (!store.eventTypes.all.some((eventType: unknown) => eventType === entry.event.constructor)) {
                throw new Error('The event type is not registered in the selected Chronicle event store');
            }
        }
        assertEventSourcesSupported(store, events);
        context.signal.throwIfAborted();
        const results = events.length === 1
            ? [await store.eventLog.append(events[0]!.eventSourceId, events[0]!.event, singleOptions(events[0]!, context))]
            : await store.eventLog.appendMany([...events], { correlationId: context.correlationId });
        const failure = checkResults(results, events.length);
        if (failure) return failure;
        // The append is acknowledged: a later cancellation cannot undo it or erase its response.
        acknowledgeCommandCommit(context);
        await waitForProjectionCompletion(results, completionTimeoutMs, context.signal);
        if (containsAppendValue(commandResponse, store)) {
            context.signal.throwIfAborted();
            throw new Error('A Chronicle command cannot return an event or command operation as its client response');
        }
        if (isArcTuple(commandResponse)) {
            context.signal.throwIfAborted();
            throw new Error('A Chronicle command cannot return an Arc tuple as its client response');
        }
        return commandResponse;
    }
}

function snapshotEvent(entry: EventForEventSourceId): EventForEventSourceId {
    if (!entry || typeof entry !== 'object') throw new Error('A Chronicle event entry must be an object');
    const { eventSourceId, event, eventSourceType, eventStreamType, eventStreamId, subject, occurred, tags } = entry;
    if (typeof eventSourceId !== 'string' || !eventSourceId || !event || typeof event !== 'object') {
        throw new Error('Every appended event must have an event source id and a registered Chronicle event type');
    }
    return { eventSourceId, event,
        ...(eventSourceType === undefined ? {} : { eventSourceType }),
        ...(eventStreamType === undefined ? {} : { eventStreamType }),
        ...(eventStreamId === undefined ? {} : { eventStreamId }),
        ...(entry.eventSource === undefined ? {} : { eventSource: entry.eventSource }),
        ...(entry.eventStream === undefined ? {} : { eventStream: entry.eventStream }),
        ...(subject === undefined ? {} : { subject }),
        ...(tags === undefined ? {} : { tags: [...tags] }),
        ...(occurred === undefined ? {} : { occurred: new Date(occurred.getTime()) }) };
}

function singleOptions(entry: EventForEventSourceId, context: ExecutionContext): AppendOptions {
    return { correlationId: context.correlationId, sourceType: entry.eventSourceType, streamType: entry.eventStreamType,
        streamId: entry.eventStreamId, eventSource: entry.eventSource, eventStream: entry.eventStream, subject: entry.subject, occurred: entry.occurred, tags: entry.tags };
}
