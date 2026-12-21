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
    /**
     * Outside Development, a caller that passes the application lock and the rehearsal's gates must also hold one of these
     * roles: a comma-separated string or a list, trimmed, blank entries dropped. Without an entry it adds no requirement.
     * It only narrows: it never opens a rehearsal its gates refuse. A value that is neither a string nor a list of strings
     * fails at startup.
     * @deprecated Declare who may select a rehearsal on the rehearsal (`availableFor`/`authorize`).
     */
    readonly rehearsalRoles?: string | readonly string[];
    /**
     * Ignored; anything but `none` is reported at startup.
     * @deprecated Declare who may select a rehearsal on the rehearsal (`availableFor`/`authorize`), and its overrides with `overrides`.
     */
    readonly overridePermission?: string;
    /**
     * Ignored; a role is reported at startup.
     * @deprecated Declare who may select a rehearsal on the rehearsal (`availableFor`/`authorize`), and its overrides with `overrides`.
     */
    readonly overrideRoles?: string | readonly string[];
}
