// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { AuditAction } from '@cratis/arc.core';
import type { Audit, AuditRecord } from '@cratis/arc.core';
import type { IEventStore } from '@cratis/chronicle';
import { AvailabilityOverridesUsed, NonDefaultContextAccepted, RehearsalRevalidationRefused, RehearsalSelectionConfirmed,
    RehearsalSelectionRefused } from './AuditEvents.js';

/** The event source of audited actions whose caller is not known. */
export const anonymousAuditEventSource = 'anonymous';

/** Get the event an audited action is appended as. Throws for an action Arc for TypeScript does not audit. */
export function auditEventFor(record: AuditRecord): object {
    const tenant = record.tenant ?? '';
    const rehearsal = record.rehearsal ?? '';
    const detail = record.detail ?? '';
    const refusal = record.refusal ?? '';
    switch (record.action) {
        case AuditAction.RehearsalSelectionConfirmed: return new RehearsalSelectionConfirmed(tenant, rehearsal, detail);
        case AuditAction.RehearsalSelectionRefused: return new RehearsalSelectionRefused(tenant, rehearsal, detail, refusal);
        case AuditAction.RehearsalRevalidationRefused: return new RehearsalRevalidationRefused(tenant, rehearsal, detail, refusal);
        case AuditAction.NonDefaultContextAccepted: return new NonDefaultContextAccepted(tenant, rehearsal, detail);
        case AuditAction.AvailabilityOverridesUsed: return new AvailabilityOverridesUsed(tenant, rehearsal, detail);
        default: throw new Error(`The audited action ${String(record.action)} has no Chronicle event`);
    }
}

/**
 * Records audited actions like the audit it wraps, and also appends an event for each to the event log, with the caller
 * as the event source. The trail belongs to production: an action audited while a request runs in a rehearsal is appended
 * to the event log of the tenant's production namespace, so it survives the rehearsal being reset or merged.
 */
export class ChronicleAudit implements Audit {
    constructor(private readonly inner: Audit, private readonly productionStore: (tenant: string | undefined) => Promise<IEventStore>) { }

    async record(record: AuditRecord): Promise<void> {
        await this.inner.record(record);
        const store = await this.productionStore(record.tenant);
        const result = await store.eventLog.append(record.subject ?? anonymousAuditEventSource, auditEventFor(record));
        if (!result.isSuccess) throw new Error(`The audited action ${AuditAction[record.action]} could not be appended to the event log`);
    }
}
