// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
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

/** What `/.cratis/rehearsals/selectable` confirms to AuthProxy: the rehearsals the caller may select and its override permission. */
export interface SelectableRehearsals {
    readonly rehearsals: readonly string[];
    readonly overridePermission: AvailabilityOverridePermission;
}
