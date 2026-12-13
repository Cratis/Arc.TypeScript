// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { RehearsalAccess } from '../rehearsals/RehearsalAccess.js';
import type { RehearsalDefinition } from '../rehearsals/RehearsalDefinition.js';
import type { AvailabilityOverridePermission } from './AvailabilityOverridePermission.js';
import type { SwitchingCaller } from './SwitchingCaller.js';

/**
 * Decides, per caller, whether it may select a rehearsal and how far it may override availability inside it. It is asked
 * on every host that is not running in Development, after the application lock (`allowRehearsalSwitching`). The default
 * evaluates the gates the rehearsal declares: `availableFor`, `authorize` and `overrides`.
 */
export interface SwitchingPolicy {
    /** Whether the caller may select the rehearsal, and who to ask when not. */
    accessTo(caller: SwitchingCaller, rehearsal: RehearsalDefinition): RehearsalAccess | Promise<RehearsalAccess>;
    /** How far the caller may override availability inside a rehearsal it may select. Production has no overrides outside Development. */
    overridePermissionFor(caller: SwitchingCaller, rehearsal: RehearsalDefinition): AvailabilityOverridePermission | Promise<AvailabilityOverridePermission>;
}
