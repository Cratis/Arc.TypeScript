// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AuditAction } from './AuditAction.js';

/** One audited action. */
export interface AuditRecord {
    /** What was audited. */
    readonly action: AuditAction;
    /** The caller the action was for, if known. Never a credential. */
    readonly subject?: string;
    /** The tenant the action happened in, if any. */
    readonly tenant?: string;
    /** The rehearsal the action was about; undefined for production. */
    readonly rehearsal?: string;
    /** Why a selection or revalidation was refused, in its wire form such as `not-available` or `forbidden`. */
    readonly refusal?: string;
    /** What else describes the action, such as the trust that accepted a context or the override permission. */
    readonly detail?: string;
}
