// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { RehearsalRefusalWireForm } from '../rehearsals/RehearsalRefusal.js';
import type { AvailabilityOverridePermission } from './AvailabilityOverridePermission.js';

/** Whether the caller can switch something: `selectable`, `fixed` (nothing to switch to), or `not-allowed`. */
export type SwitchingState = 'selectable' | 'fixed' | 'not-allowed';

/** What `/.cratis/me` reports the caller can switch. */
export interface SwitchingStatus {
    readonly tenant: SwitchingState;
    readonly rehearsal: SwitchingState;
    readonly user: SwitchingState;
    readonly overrides: AvailabilityOverridePermission;
}

/** What `/.cratis/rehearsals/selectable` confirms to AuthProxy. */
export interface SelectableRehearsals {
    /** The names of the rehearsals the caller may select. */
    readonly rehearsals: readonly string[];
    /** How far the caller may override availability inside the asked rehearsal; production has none. */
    readonly overridePermission: AvailabilityOverridePermission;
    /** Why the caller may not select the asked rehearsal; absent when it may, or when none was asked. */
    readonly refusal?: Exclude<RehearsalRefusalWireForm, 'not-proven'>;
}
