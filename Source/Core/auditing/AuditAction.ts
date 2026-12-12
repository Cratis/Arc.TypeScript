// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** What was audited. The values are stable: they are the event ids of the audit log entries, shared with Arc on .NET. */
export enum AuditAction {
    /** A caller's selection of a rehearsal was confirmed for AuthProxy (`purpose=select`). */
    RehearsalSelectionConfirmed = 9100,
    /** A caller's selection of a rehearsal was refused (`purpose=select`). */
    RehearsalSelectionRefused = 9101,
    /** An earlier selection of a rehearsal no longer holds (`purpose=revalidate`). */
    RehearsalRevalidationRefused = 9102,
    /** A caller's selection of a tenant was confirmed. */
    TenantSelectionConfirmed = 9103,
    /** A caller's selection of a tenant was refused. */
    TenantSelectionRefused = 9104,
    /** An earlier selection of a tenant no longer holds. */
    TenantRevalidationRefused = 9105,
    /** The host accepted a request to run in a rehearsal directly: in Development or through the switching policy. */
    NonDefaultContextAccepted = 9106,
    /** A request carried availability overrides the caller may apply. */
    AvailabilityOverridesUsed = 9107
}
