// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityOverridePermission } from './AvailabilityOverridePermission.js';
import type { SwitchingPolicy } from './SwitchingPolicy.js';

/**
 * What callers may switch on a host that is not running in Development. Everything is off by default; Development
 * hosts let tooling switch freely. Bound from `Cratis:Arc:Switching`.
 */
export interface SwitchingOptions {
    /** Report tenant selection as `selectable` in `/.cratis/me`; the tenant itself is still resolved by the tenancy options. */
    readonly allowTenantSwitching?: boolean;
    /** The application lock for rehearsals: without it no request may run in a rehearsal. */
    readonly allowRehearsalSwitching?: boolean;
    /** Comma-separated roles that may select a rehearsal; empty means any authenticated caller. */
    readonly rehearsalRoles?: string;
    /** How far callers in the override roles may override availability; defaults to `none`. */
    readonly overridePermission?: AvailabilityOverridePermission;
    /** Comma-separated roles that get the override permission; empty means any authenticated caller. */
    readonly overrideRoles?: string;
    /** Replaces the role-based policy built from the settings above. */
    readonly policy?: SwitchingPolicy;
}
