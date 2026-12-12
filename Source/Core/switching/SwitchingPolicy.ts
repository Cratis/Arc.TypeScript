// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../identity/Principal.js';
import type { RehearsalDefinition } from '../rehearsals/RehearsalDefinition.js';
import type { AvailabilityOverridePermission } from './AvailabilityOverridePermission.js';

/**
 * Decides, per caller, which rehearsals it may select and how far it may override availability. It is asked on every
 * host that is not running in Development. The application lock (`allowRehearsalSwitching`) is checked before it.
 */
export interface SwitchingPolicy {
    /** Whether the caller may run requests in the rehearsal. */
    canSelectRehearsal(principal: Principal | undefined, rehearsal: RehearsalDefinition): boolean | Promise<boolean>;
    /** How far the caller's availability overrides may change availability. */
    overridePermissionFor(principal: Principal | undefined): AvailabilityOverridePermission | Promise<AvailabilityOverridePermission>;
}
