// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { field } from '@cratis/fundamentals';
import { eventType } from '@cratis/chronicle/events';
import { ArcApplication, command, key } from '@cratis/arc.core';
import type { IChronicleClient, IEventStore } from '@cratis/chronicle';
import type { AppendResult, EventForEventSourceId, ScheduledEvent } from '@cratis/chronicle/eventSequences';
import sinon from 'sinon';
import { accepted } from '../../for_ChronicleCommand/given/a_command_with_typed_ports.js';
import { eventsWithSchedules } from '../../index.js';

export const due = new Date('2026-12-15T10:00:00.000Z');

@eventType()
export class TrialGranted { @field(Number) days: number; constructor(days = 0) { this.days = days; } }
@eventType()
export class TrialExpired { @field(String) endsAt: string; constructor(endsAt = '') { this.endsAt = endsAt; } }

@command()
export class GrantTrial {
    @field(String) @key() id = '';
    handle() {
        return eventsWithSchedules([new TrialGranted(14)], [{ key: `trial:${this.id}`, due, eventSourceId: this.id, event: new TrialExpired('later') }]);
    }
}
@command()
export class ScheduleOnly {
    @field(String) @key() id = '';
    handle() { return eventsWithSchedules([], [{ key: 'k', due, eventSourceId: this.id, event: new TrialExpired('later') }]); }
}

export class a_command_that_schedules {
    answer: { events: AppendResult[]; schedules: unknown[]; errors: string[]; isSuccess: boolean } | undefined;
    readonly appendMany = sinon.stub().callsFake(async (entries: EventForEventSourceId[]): Promise<AppendResult[]> => entries.map(() => accepted()));
    readonly appendManyWithSchedules = sinon.stub().callsFake(async (entries: EventForEventSourceId[], schedules: ScheduledEvent[]) =>
        this.answer ?? { events: entries.map(() => accepted()), schedules: schedules.map(() => ({ isScheduled: true })), errors: [], isSuccess: true });
    // One store object for every call: a nested command must use the same store as the command that started the unit of work.
    readonly store = {
        eventTypes: { all: [TrialGranted, TrialExpired] },
        eventLog: { appendMany: this.appendMany, appendManyWithSchedules: this.appendManyWithSchedules }
    } as unknown as IEventStore;
    readonly getEventStore = sinon.stub().callsFake(async (): Promise<IEventStore> => this.store);
    readonly options = { eventStore: 'Trials', client: { getEventStore: this.getEventStore } as unknown as IChronicleClient };
    async build(...more: Parameters<ReturnType<typeof ArcApplication.createBuilder>['add']>) {
        const builder = ArcApplication.createBuilder();
        builder.withChronicle(this.options);
        builder.add(GrantTrial, ScheduleOnly, TrialGranted, TrialExpired, ...more);
        return builder.build();
    }
}
