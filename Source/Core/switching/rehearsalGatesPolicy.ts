// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityExpression } from '../availability/AvailabilityExpression.js';
import { RehearsalAccess } from '../rehearsals/RehearsalAccess.js';
import type { RehearsalDefinition, RehearsalGates } from '../rehearsals/RehearsalDefinition.js';
import { areRehearsalGatesDeclared } from '../rehearsals/Rehearsals.js';
import type { SwitchingCaller } from './SwitchingCaller.js';
import type { SwitchingPolicy } from './SwitchingPolicy.js';

/** Evaluates the gates of a rehearsal for a caller. */
export interface RehearsalGateEvaluator {
    /**
     * Whether every availability gate holds for the caller, with its production audiences only: tenant, user and system
     * grants, never a rehearsal's preset or overrides. False when one cannot be decided.
     */
    isAvailableTo(caller: SwitchingCaller, gates: readonly AvailabilityExpression[]): Promise<boolean>;
    /** Whether the caller satisfies the named authorization policy for the rehearsal. False when it cannot be decided. */
    isAuthorizedBy(caller: SwitchingCaller, policy: string, rehearsal: RehearsalDefinition): Promise<boolean>;
}

async function decide(evaluator: RehearsalGateEvaluator, caller: SwitchingCaller, rehearsal: RehearsalDefinition, gates: RehearsalGates): Promise<RehearsalAccess> {
    if (!areRehearsalGatesDeclared(gates) || caller.principal?.isAuthenticated !== true) return RehearsalAccess.Forbidden;
    if (gates.availability.length > 0 && !await evaluator.isAvailableTo(caller, gates.availability)) return RehearsalAccess.NotAvailable;
    if (gates.policy !== undefined && !await evaluator.isAuthorizedBy(caller, gates.policy, rehearsal)) return RehearsalAccess.Forbidden;
    return RehearsalAccess.Selectable;
}

/**
 * The default {@link SwitchingPolicy}: evaluates the gates a rehearsal declares, availability first, then authorization.
 * - A caller may select a rehearsal when it is authenticated, the rehearsal is available to it and it satisfies the
 *   rehearsal's policy. With only one gate declared, that one decides; with none, nobody may select it.
 * - The overrides follow the same rules with the gates of the rehearsal's `overrides`, and only inside the rehearsal.
 */
export function rehearsalGatesPolicy(evaluator: RehearsalGateEvaluator): SwitchingPolicy {
    return {
        accessTo: (caller, rehearsal) => decide(evaluator, caller, rehearsal, rehearsal.access),
        overridePermissionFor: async (caller, rehearsal) => rehearsal.overrides.permission !== 'none' &&
            await decide(evaluator, caller, rehearsal, rehearsal.overrides.gates) === RehearsalAccess.Selectable ? rehearsal.overrides.permission : 'none'
    };
}
