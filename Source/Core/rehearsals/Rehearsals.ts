// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { InvalidRehearsal } from './InvalidRehearsal.js';
import type { RehearsalDeclaration, RehearsalDefinition } from './RehearsalDefinition.js';
import { isValidRehearsalName } from './RehearsalName.js';

const clean = (values: readonly string[] | undefined): readonly string[] =>
    Object.freeze([...new Set((values ?? []).map(value => value.trim()).filter(value => value.length > 0))]);

/** The rehearsals an application declares, looked up without regard to case. */
export class Rehearsals {
    readonly #byName = new Map<string, RehearsalDefinition>();

    /**
     * Check and normalize the declarations.
     * @throws {@link InvalidRehearsal} when a name is invalid, reserved or declared more than once.
     */
    constructor(declarations: readonly RehearsalDeclaration[] = []) {
        for (const declaration of declarations) {
            if (!isValidRehearsalName(declaration.name))
                throw new InvalidRehearsal(`'${String(declaration.name)}' cannot name a rehearsal: use a letter followed by up to 31 letters, digits or dashes, other than Production and Main.`);
            const key = declaration.name.toLowerCase();
            if (this.#byName.has(key)) throw new InvalidRehearsal(`The rehearsal '${declaration.name}' is declared more than once.`);
            this.#byName.set(key, Object.freeze({ name: declaration.name, description: declaration.description ?? '',
                grants: clean(declaration.grants), suspends: clean(declaration.suspends) }));
        }
    }

    /** Every declared rehearsal, in declaration order. */
    get all(): readonly RehearsalDefinition[] { return [...this.#byName.values()]; }

    /** The declared rehearsal with the name, without regard to case. */
    get(name: string): RehearsalDefinition | undefined { return this.#byName.get(name.toLowerCase()); }
}
