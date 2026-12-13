// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { field } from '@cratis/fundamentals';
import { eventType } from '@cratis/chronicle/events';

// The audit trail of switching, with the event type ids and properties of Arc on .NET, so either can read the other's trail.

/** AuthProxy's selection of a rehearsal for a caller was confirmed. */
@eventType('RehearsalSelectionConfirmed')
export class RehearsalSelectionConfirmed {
    @field(String) tenant: string;
    @field(String) rehearsal: string;
    @field(String) detail: string;
    constructor(tenant = '', rehearsal = '', detail = '') { this.tenant = tenant; this.rehearsal = rehearsal; this.detail = detail; }
}

/** A caller's selection of a rehearsal was refused; `refusal` says why, such as `not-available` or `forbidden`. */
@eventType('RehearsalSelectionRefused')
export class RehearsalSelectionRefused {
    @field(String) tenant: string;
    @field(String) rehearsal: string;
    @field(String) detail: string;
    @field(String) refusal: string;
    constructor(tenant = '', rehearsal = '', detail = '', refusal = '') {
        this.tenant = tenant; this.rehearsal = rehearsal; this.detail = detail; this.refusal = refusal;
    }
}

/** An earlier selection of a rehearsal no longer holds. */
@eventType('RehearsalRevalidationRefused')
export class RehearsalRevalidationRefused {
    @field(String) tenant: string;
    @field(String) rehearsal: string;
    @field(String) detail: string;
    @field(String) refusal: string;
    constructor(tenant = '', rehearsal = '', detail = '', refusal = '') {
        this.tenant = tenant; this.rehearsal = rehearsal; this.detail = detail; this.refusal = refusal;
    }
}

/** A host reached directly accepted a request to run in a rehearsal, without AuthProxy. */
@eventType('NonDefaultContextAccepted')
export class NonDefaultContextAccepted {
    @field(String) tenant: string;
    @field(String) rehearsal: string;
    @field(String) detail: string;
    constructor(tenant = '', rehearsal = '', detail = '') { this.tenant = tenant; this.rehearsal = rehearsal; this.detail = detail; }
}

/** A request applied availability overrides. */
@eventType('AvailabilityOverridesUsed')
export class AvailabilityOverridesUsed {
    @field(String) tenant: string;
    @field(String) rehearsal: string;
    @field(String) detail: string;
    constructor(tenant = '', rehearsal = '', detail = '') { this.tenant = tenant; this.rehearsal = rehearsal; this.detail = detail; }
}

/** Every event the audit trail is appended as. */
export const auditEventTypes = [RehearsalSelectionConfirmed, RehearsalSelectionRefused, RehearsalRevalidationRefused,
    NonDefaultContextAccepted, AvailabilityOverridesUsed] as const;
