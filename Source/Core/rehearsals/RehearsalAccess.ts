// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/** Whether a caller may select a rehearsal and, when not, who to ask. The values are the wire forms. */
export enum RehearsalAccess {
    /** The caller may select the rehearsal. */
    Selectable = 'selectable',
    /** The rehearsal is not available to the caller: the operator grants the audiences it is available for. */
    NotAvailable = 'not-available',
    /** The caller is not permitted to select the rehearsal: the application owner decides who is. */
    Forbidden = 'forbidden'
}
