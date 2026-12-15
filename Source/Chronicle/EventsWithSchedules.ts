// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { ScheduledEvent } from '@cratis/chronicle/eventSequences';

/**
 * Events to append now together with events for Chronicle to append when they are due.
 *
 * A command that records a fact and the moment it ends makes two changes that belong together. Return both and Arc commits them
 * in one transaction, so a refused event never leaves a schedule behind and a crash never leaves a fact that never ends. The key
 * of a schedule names it, unique in the event sequence; a pending schedule of the same key is replaced. The scheduled event is
 * frozen when the command runs, and event types with personal or protected data are refused.
 */
export class EventsWithSchedules {
    constructor(readonly events: readonly unknown[], readonly schedules: readonly ScheduledEvent[]) {}
}

/**
 * Return events to append now with scheduled events to commit with them.
 * @param events - The events to append, bare or routed. At least one is required.
 * @param schedules - The events to append when they are due.
 * @returns The value a command returns.
 */
export function eventsWithSchedules(events: readonly unknown[], schedules: readonly ScheduledEvent[]): EventsWithSchedules {
    return new EventsWithSchedules(events, schedules);
}
