// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentRehearsal } from './currentRehearsal.js';

type Disposable = { [Symbol.asyncDispose]?: () => Promise<void>; [Symbol.dispose]?: () => void };

/**
 * One instance per rehearsal, such as a client of a third party's test system, created on first use. Production is the
 * instance for no rehearsal. Disposing disposes every instance that was created.
 */
export class RehearsalInstances<T> implements AsyncDisposable {
    readonly #instances = new Map<string, T>();

    /** @param create Creates the instance for a rehearsal, or for production when the rehearsal is undefined. */
    constructor(readonly create: (rehearsal: string | undefined) => T) {}

    /** The instance of the rehearsal, matched without regard to case; production's when undefined. */
    for(rehearsal?: string): T {
        const key = rehearsal?.toLowerCase() ?? '';
        if (!this.#instances.has(key)) this.#instances.set(key, this.create(rehearsal));
        return this.#instances.get(key)!;
    }

    /** The instance of the rehearsal the current request runs in. */
    get current(): T {
        return this.for(currentRehearsal().rehearsal?.name);
    }

    async [Symbol.asyncDispose](): Promise<void> {
        const instances = [...this.#instances.values()] as unknown[];
        this.#instances.clear();
        const outcomes = await Promise.allSettled(instances.map(async instance => {
            const disposable = instance as Disposable | null;
            if (typeof disposable?.[Symbol.asyncDispose] === 'function') await disposable[Symbol.asyncDispose]!();
            else if (typeof disposable?.[Symbol.dispose] === 'function') disposable[Symbol.dispose]!();
        }));
        const failures = outcomes.filter(outcome => outcome.status === 'rejected').map(outcome => outcome.reason as unknown);
        if (failures.length) throw new AggregateError(failures, 'Disposing rehearsal instances failed');
    }
}
