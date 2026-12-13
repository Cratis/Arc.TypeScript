// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { AvailabilityExpression } from '../availability/AvailabilityExpression.js';
import { InvalidRehearsal } from './InvalidRehearsal.js';
import type { RehearsalDeclaration, RehearsalDefinition, RehearsalGates } from './RehearsalDefinition.js';
import { isValidRehearsalName } from './RehearsalName.js';

const clean = (values: readonly string[] | undefined): readonly string[] =>
    Object.freeze([...new Set((values ?? []).map(value => value.trim()).filter(value => value.length > 0))]);

const noGates: RehearsalGates = Object.freeze({ availability: Object.freeze([]) });

function gates(name: string, availableFor: AvailabilityExpression | readonly AvailabilityExpression[] | undefined, policy: string | undefined): RehearsalGates {
    if (policy !== undefined && (typeof policy !== 'string' || !policy.trim()))
        throw new InvalidRehearsal(`The rehearsal '${name}' names an empty authorization policy.`);
    const availability: readonly AvailabilityExpression[] = availableFor === undefined ? [] : Array.isArray(availableFor)
        ? [...availableFor as readonly AvailabilityExpression[]] : [availableFor as AvailabilityExpression];
    if (availability.length === 0 && policy === undefined) return noGates;
    return Object.freeze({ availability: Object.freeze(availability), ...policy === undefined ? {} : { policy: policy.trim() } });
}

/** Whether any gate is declared; with none, nobody passes them outside Development. */
export const areRehearsalGatesDeclared = (gates: RehearsalGates): boolean => gates.availability.length > 0 || gates.policy !== undefined;

/** The rehearsals an application declares, looked up without regard to case. */
export class Rehearsals {
    readonly #byName = new Map<string, RehearsalDefinition>();

    /**
     * Check and normalize the declarations.
     * @throws {@link InvalidRehearsal} when a name is invalid, reserved or declared more than once, or an override permission is not valid.
     */
    constructor(declarations: readonly RehearsalDeclaration[] = []) {
        for (const declaration of declarations) {
            if (!isValidRehearsalName(declaration.name))
                throw new InvalidRehearsal(`'${String(declaration.name)}' cannot name a rehearsal: use a letter followed by up to 31 letters, digits or dashes, other than Production and Main.`);
            const key = declaration.name.toLowerCase();
            if (this.#byName.has(key)) throw new InvalidRehearsal(`The rehearsal '${declaration.name}' is declared more than once.`);
            const overrides = declaration.overrides;
            if (overrides !== undefined && overrides.permission !== 'narrow' && overrides.permission !== 'widen')
                throw new InvalidRehearsal(`The overrides of the rehearsal '${declaration.name}' must be narrow or widen.`);
            this.#byName.set(key, Object.freeze({ name: declaration.name, description: declaration.description ?? '',
                grants: clean(declaration.grants), suspends: clean(declaration.suspends),
                access: gates(declaration.name, declaration.availableFor, declaration.authorize),
                overrides: Object.freeze(overrides === undefined ? { permission: 'none' as const, gates: noGates }
                    : { permission: overrides.permission, gates: gates(declaration.name, overrides.availableFor, overrides.authorize) }),
                chronicle: Object.freeze({ allowMerge: declaration.chronicle?.allowMerge === true }) }));
        }
    }

    /** Every declared rehearsal, in declaration order. */
    get all(): readonly RehearsalDefinition[] { return [...this.#byName.values()]; }

    /** The declared rehearsal with the name, without regard to case. */
    get(name: string): RehearsalDefinition | undefined { return this.#byName.get(name.toLowerCase()); }

    /**
     * The rehearsal stored under a name, such as the lowercased name in a Chronicle namespace: the declared one when there
     * is one, otherwise a rehearsal the application no longer declares, with no preset, no gates and no overrides, so its
     * work still runs as a rehearsal, with production's configuration where it has none of its own.
     * @returns undefined when the name is not a valid rehearsal name.
     */
    stored(name: string): RehearsalDefinition | undefined {
        const declared = this.get(name);
        if (declared) return declared;
        if (!isValidRehearsalName(name)) return undefined;
        return Object.freeze({ name, description: '', grants: Object.freeze([]), suspends: Object.freeze([]), access: noGates,
            overrides: Object.freeze({ permission: 'none' as const, gates: noGates }), chronicle: Object.freeze({ allowMerge: false }) });
    }

    /** The authorization policies the rehearsals name, to check against the registered ones. */
    get policies(): readonly string[] {
        return [...new Set(this.all.flatMap(rehearsal => [rehearsal.access.policy, rehearsal.overrides.gates.policy]).filter((_): _ is string => _ !== undefined))];
    }

    /** Whether any rehearsal declares availability gates, which need availability to be evaluated. */
    get usesAvailability(): boolean {
        return this.all.some(rehearsal => rehearsal.access.availability.length > 0 || rehearsal.overrides.gates.availability.length > 0);
    }
}
