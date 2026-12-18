// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Principal } from '../../identity/Principal.js';

function freezeClaimGraph(value: unknown, seen: WeakSet<object>, depth: number): void {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    if (depth > 32) throw new Error('Principal claim graph exceeds maximum depth');
    seen.add(value);
    for (const member of Object.values(value)) freezeClaimGraph(member, seen, depth + 1);
    Object.freeze(value);
}

/** Keep one subscription's mutable claim graph out of every other subscription. */
export function clonePrincipal(principal: Principal | undefined): Principal | undefined {
    if (!principal) return undefined;
    const copy: Principal = {
        id: principal.id, name: principal.name, roles: [...principal.roles],
        isAuthenticated: principal.isAuthenticated,
        ...(principal.claims === undefined ? {} : { claims: structuredClone(principal.claims) }),
        ...(principal.claimValues === undefined ? {} : { claimValues: structuredClone(principal.claimValues) })
    };
    freezeClaimGraph(copy, new WeakSet(), 0);
    return copy;
}
