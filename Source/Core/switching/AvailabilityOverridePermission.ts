// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * How far a caller's availability overrides may change availability: `none` drops them, `narrow` may only switch
 * audiences and parts off, and `widen` may switch them on and off. Suspensions are never overridable.
 */
export type AvailabilityOverridePermission = 'none' | 'narrow' | 'widen';

const order: readonly AvailabilityOverridePermission[] = ['none', 'narrow', 'widen'];

/** Read a permission from its wire form, case-insensitively; undefined when it is not one. */
export function parseAvailabilityOverridePermission(value: unknown): AvailabilityOverridePermission | undefined {
    if (typeof value !== 'string') return undefined;
    const lowered = value.trim().toLowerCase();
    return order.find(permission => permission === lowered);
}
