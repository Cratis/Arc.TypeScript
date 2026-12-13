// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** The names Arc uses for audit log entries, the audit span event and the request span attributes, shared with Arc on .NET. */
export const AuditTelemetry = {
    /** The category of audit log entries. */
    category: 'audit',
    /** The span event added for each audited action. */
    spanEvent: 'cratis.audit',
    /** The span attribute naming the tenant of a request. */
    tenant: 'cratis.tenant',
    /** The span attribute naming the rehearsal of a request; absent for production. */
    rehearsal: 'cratis.rehearsal',
    /** The span attribute telling whether a request runs in anything else than production without overrides. */
    selectionElevated: 'cratis.selection.elevated',
    /** The span event attribute naming the audited action. */
    action: 'cratis.audit.action',
    /** The span event attribute naming why a selection was refused, such as `not-available` or `forbidden`. */
    refusal: 'cratis.audit.refusal'
} as const;
