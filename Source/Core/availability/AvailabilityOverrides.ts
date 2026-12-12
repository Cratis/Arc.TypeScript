// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityOverridePermission } from '../switching/AvailabilityOverridePermission.js';

/** What a caller's overrides switch on or off for its own requests: declared audiences and part paths (`Module/Feature/Slice`). */
export interface AvailabilityOverrides {
    readonly enabledAudiences: readonly string[];
    readonly disabledAudiences: readonly string[];
    readonly enabledPaths: readonly string[];
    readonly disabledPaths: readonly string[];
}

/** Overrides that switch nothing. */
export const noAvailabilityOverrides: AvailabilityOverrides = Object.freeze({
    enabledAudiences: [], disabledAudiences: [], enabledPaths: [], disabledPaths: []
});

/** Whether the overrides switch nothing. */
export function isEmptyAvailabilityOverrides(overrides: AvailabilityOverrides): boolean {
    return overrides.enabledAudiences.length === 0 && overrides.disabledAudiences.length === 0 &&
        overrides.enabledPaths.length === 0 && overrides.disabledPaths.length === 0;
}

/** Keep what the permission allows: `widen` keeps everything, `narrow` only what is switched off, `none` nothing. */
export function permittedAvailabilityOverrides(overrides: AvailabilityOverrides, permission: AvailabilityOverridePermission): AvailabilityOverrides {
    switch (permission) {
        case 'widen': return overrides;
        case 'narrow': return Object.freeze({ ...overrides, enabledAudiences: [], enabledPaths: [] });
        default: return noAvailabilityOverrides;
    }
}
