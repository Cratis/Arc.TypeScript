// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityExpression } from '../availability/AvailabilityExpression.js';
import type { AvailabilityOverridePermission } from '../switching/AvailabilityOverridePermission.js';

/**
 * The gates a caller passes to be let in: availability first ("is it there for you"), then authorization ("are you
 * allowed"). With none declared, nobody passes them outside Development.
 */
export interface RehearsalGates {
    /** Availability gates, all of which must hold. The caller's audiences are evaluated as in production. */
    readonly availability: readonly AvailabilityExpression[];
    /** The name of the authorization policy, from `authorizationPolicies`, the caller must satisfy. */
    readonly policy?: string;
}

/** How far callers inside a rehearsal may override availability, and who may. */
export interface RehearsalOverrides {
    /** `none` when the rehearsal allows no overrides: outside Development it runs as declared. */
    readonly permission: AvailabilityOverridePermission;
    /** The gates a caller passes to be given the permission. */
    readonly gates: RehearsalGates;
}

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
    /** Who may select the rehearsal outside Development. */
    readonly access: RehearsalGates;
    /** Who may override availability inside the rehearsal outside Development, and how far. */
    readonly overrides: RehearsalOverrides;
    /** How the rehearsal is kept in Chronicle, when the application uses it. */
    readonly chronicle: RehearsalChronicleSettings;
}

/** How a rehearsal is kept in Chronicle. */
export interface RehearsalChronicleSettings {
    /** Whether the rehearsal's events may be merged into production; off by default. Merging deletes the rehearsal. */
    readonly allowMerge: boolean;
}

/** Who may override availability inside a rehearsal, and how far. */
export interface RehearsalOverridesDeclaration {
    /** `narrow` may only switch audiences and parts off; `widen` may switch them on and off. */
    readonly permission: Exclude<AvailabilityOverridePermission, 'none'>;
    /** The availability gates a caller must pass, evaluated with its production audiences. */
    readonly availableFor?: AvailabilityExpression | readonly AvailabilityExpression[];
    /** The authorization policy a caller must satisfy. */
    readonly authorize?: string;
}

/** How a rehearsal is declared; only the name is required. */
export interface RehearsalDeclaration {
    readonly name: string;
    readonly description?: string;
    readonly grants?: readonly string[];
    readonly suspends?: readonly string[];
    /**
     * Who the rehearsal is available for: availability gates evaluated with the caller's production audiences (tenant, user
     * and system grants), never the rehearsal's own preset, so a rehearsal cannot make itself available. Requires `availability`.
     */
    readonly availableFor?: AvailabilityExpression | readonly AvailabilityExpression[];
    /** The authorization policy, from `authorizationPolicies`, a caller must satisfy to select the rehearsal. */
    readonly authorize?: string;
    /** Lets callers override availability inside the rehearsal. Without it, the rehearsal runs as declared outside Development. */
    readonly overrides?: RehearsalOverridesDeclaration;
    /** How the rehearsal is kept in Chronicle: `allowMerge` lets its events be merged into production. */
    readonly chronicle?: Partial<RehearsalChronicleSettings>;
}
