// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { isEmptyAvailabilityOverrides, noAvailabilityOverrides, type AvailabilityOverrides } from '../availability/AvailabilityOverrides.js';
import type { AvailabilityOverridePermission } from '../switching/AvailabilityOverridePermission.js';
import type { RehearsalDefinition } from './RehearsalDefinition.js';
import { RehearsalTrust } from './RehearsalTrust.js';

/** The rehearsal a request runs in, and the availability overrides it applies. */
export interface RehearsalContext {
    /** The declared rehearsal, or undefined for production. */
    readonly rehearsal?: RehearsalDefinition;
    /** The caller's decoded overrides, already limited to what {@link overridePermission} allows. */
    readonly overrides: AvailabilityOverrides;
    /** How far the caller's overrides may change availability. */
    readonly overridePermission: AvailabilityOverridePermission;
    /** Why the context was accepted. */
    readonly trust: RehearsalTrust;
}

/** The context of a request that runs in production with no overrides. */
export const productionRehearsalContext: RehearsalContext = Object.freeze({
    overrides: noAvailabilityOverrides, overridePermission: 'none', trust: RehearsalTrust.Default
});

/**
 * The context of work the system runs in a rehearsal, such as a reactor handling events appended in it: no overrides,
 * and production when no rehearsal is given.
 */
export function systemRehearsalContext(rehearsal: RehearsalDefinition | undefined): RehearsalContext {
    return rehearsal === undefined ? productionRehearsalContext : Object.freeze({ ...productionRehearsalContext, rehearsal });
}

/** Whether a request runs in anything else than production without overrides. */
export function isElevatedRehearsalContext(context: RehearsalContext): boolean {
    return context.rehearsal !== undefined || !isEmptyAvailabilityOverrides(context.overrides);
}
