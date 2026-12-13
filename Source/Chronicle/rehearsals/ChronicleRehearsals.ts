// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { RehearsalDefinition } from '@cratis/arc.core';
import type { IEventStore } from '@cratis/chronicle';
import { RehearsalNamespaces } from './RehearsalNamespaces.js';

/** Opens an event store in a namespace. */
export type EventStoreOpener = (namespace: string) => Promise<IEventStore>;

/** Receives a failure to register or open a rehearsal; it never fails the work. */
export type RehearsalRegistrationReporter = (error: Error) => void | Promise<void>;

/**
 * Registers the application's declared rehearsals with Chronicle, with their merge setting, once per production namespace.
 * Chronicle keeps a catalog of rehearsals per namespace and registers a rehearsal it does not know the first time it is
 * appended to, with merging off; registering first records the declared setting. A failed registration is reported and
 * tried again the next time; it never fails the work.
 */
export class ChronicleRehearsals {
    readonly #registrations = new Map<string, Promise<void>>();

    constructor(private readonly open: EventStoreOpener, private readonly report: RehearsalRegistrationReporter) { }

    /** Make sure a rehearsal is registered in a production namespace. */
    ensureRegistered(production: string, rehearsal: RehearsalDefinition): Promise<void> {
        const key = `${production}\n${rehearsal.name.toLowerCase()}`;
        let registration = this.#registrations.get(key);
        if (!registration) {
            registration = this.#register(production, rehearsal).catch(async (error: unknown) => {
                if (this.#registrations.get(key) === registration) this.#registrations.delete(key);
                await this.#reported(new Error(`Could not register the rehearsal ${rehearsal.name} with Chronicle in the namespace ${production}; ` +
                    'it is tried again on its next use', { cause: error }));
            });
            this.#registrations.set(key, registration);
        }
        return registration;
    }

    /**
     * Register every rehearsal in a production namespace and open its event store, so the reactors, reducers and
     * projections of the client run in it.
     */
    async registerAll(production: string, rehearsals: readonly RehearsalDefinition[]): Promise<void> {
        for (const rehearsal of rehearsals) {
            await this.ensureRegistered(production, rehearsal);
            try { await this.open(RehearsalNamespaces.for(production, rehearsal.name)); }
            catch (error) {
                await this.#reported(new Error(`Could not open the event store of the rehearsal ${rehearsal.name} in the namespace ${production}; ` +
                    'its reactors start on its next use', { cause: error }));
            }
        }
    }

    async #register(production: string, rehearsal: RehearsalDefinition): Promise<void> {
        const store = await this.open(production);
        // A custom event store written before rehearsals has no branches; Chronicle registers the rehearsal on first append.
        await store.branches?.registerRehearsal(rehearsal.name, rehearsal.chronicle.allowMerge);
    }

    async #reported(error: Error): Promise<void> {
        try { await this.report(error); }
        catch { /* A failing reporter never fails the work. */ }
    }
}
