// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { SwitchingPolicy } from './SwitchingPolicy.js';

/**
 * What callers may switch on a host that is not running in Development. Everything is off by default; Development
 * hosts let tooling switch freely. Who may select a rehearsal, and who may override availability inside it, is declared
 * on the rehearsal itself (`availableFor`, `authorize`, `overrides`). Bound from `Cratis:Arc:Switching`.
 */
export interface SwitchingOptions {
    /** Report tenant selection as `selectable` in `/.cratis/me`; the tenant itself is still resolved by the tenancy options. */
    readonly allowTenantSwitching?: boolean;
    /** The application lock for rehearsals: without it no request may run in a rehearsal. */
    readonly allowRehearsalSwitching?: boolean;
    /** Replaces the default policy, which evaluates the gates each rehearsal declares. */
    readonly policy?: SwitchingPolicy;
}
