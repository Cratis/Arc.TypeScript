// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.

/**
 * A rehearsal the application declares: a stage inside the production deployment to try things out in. Its preset is
 * applied on top of production's availability for every request that runs in it.
 */
export interface RehearsalDefinition {
    /** The name; unique without regard to case. */
    readonly name: string;
    /** What the rehearsal is for, shown to developers and operators. */
    readonly description: string;
    /** The declared audiences every request in the rehearsal holds. Audiences the application does not declare are ignored. */
    readonly grants: readonly string[];
    /** The part paths (`Module/Feature/Slice`) suspended in the rehearsal. No override can switch them on. */
    readonly suspends: readonly string[];
}

/** How a rehearsal is declared; only the name is required. */
export type RehearsalDeclaration = Pick<RehearsalDefinition, 'name'> & Partial<Omit<RehearsalDefinition, 'name'>>;
