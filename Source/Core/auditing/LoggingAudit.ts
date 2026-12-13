// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { trace, type Attributes } from '@opentelemetry/api';
import type { Audit } from './Audit.js';
import { AuditAction } from './AuditAction.js';
import type { AuditRecord } from './AuditRecord.js';
import { AuditTelemetry } from './AuditTelemetry.js';

/** One structured audit log entry. */
export interface AuditLogEntry {
    /** Always `audit`. */
    readonly category: typeof AuditTelemetry.category;
    /** The stable event id: the {@link AuditAction} value. */
    readonly eventId: AuditAction;
    /** The name of the action. */
    readonly action: string;
    readonly subject?: string;
    readonly tenant?: string;
    readonly rehearsal?: string;
    readonly refusal?: string;
    readonly detail?: string;
    /** The rendered message, the same as Arc on .NET writes. */
    readonly message: string;
}

const writeToConsole = (entry: AuditLogEntry): void => console.info(JSON.stringify(entry));

/**
 * The default {@link Audit}: a structured log entry in the `audit` category with the action as its stable event id, and a
 * `cratis.audit` event on the active OpenTelemetry span. Entries go to `console.info` as one JSON line unless another writer is given.
 */
export class LoggingAudit implements Audit {
    constructor(readonly write: (entry: AuditLogEntry) => void = writeToConsole) {}

    record(record: AuditRecord): void {
        const action = AuditAction[record.action] ?? String(record.action);
        const { subject, tenant, rehearsal, refusal, detail } = record;
        this.write({ category: AuditTelemetry.category, eventId: record.action, action, subject, tenant, rehearsal, refusal, detail,
            message: `Audit ${action}: subject '${subject ?? ''}', tenant '${tenant ?? ''}', rehearsal '${rehearsal ?? ''}', refusal '${refusal ?? ''}', ${detail ?? ''}` });
        const attributes: Attributes = { [AuditTelemetry.action]: action };
        if (tenant !== undefined) attributes[AuditTelemetry.tenant] = tenant;
        if (rehearsal !== undefined) attributes[AuditTelemetry.rehearsal] = rehearsal;
        if (refusal !== undefined) attributes[AuditTelemetry.refusal] = refusal;
        trace.getActiveSpan()?.addEvent(AuditTelemetry.spanEvent, attributes);
    }
}
