// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ChronicleClient, ChronicleOptions } from '@cratis/chronicle';
import type { IEventStore, ReadModelNamingPolicy } from '@cratis/chronicle';
import type { ArcServer, ExecutionContext, ReadModelCollectionName } from '@cratis/arc.core';
import type { ClientArtifactsActivator } from '@cratis/chronicle/artifacts';
import { reactorCommandResultHandler } from './reactorCommands.js';
import type { ChronicleRegistration } from './ChronicleOptions.js';
import type { ChronicleArtifacts } from './ChronicleArtifacts.js';
import { ChronicleRehearsals } from './rehearsals/ChronicleRehearsals.js';
import { RehearsalNamespaces } from './rehearsals/RehearsalNamespaces.js';

/** Select a trusted tenant namespace and own only clients created by this integration. */
export class ChronicleRuntime {
    readonly #client;
    readonly #owned;
    readonly #rehearsals: ChronicleRehearsals;
    #disposed = false;
    constructor(readonly options: ChronicleRegistration, readonly artifacts: ChronicleArtifacts, server: () => ArcServer,
        artifactActivator?: ClientArtifactsActivator, collectionName?: ReadModelCollectionName) {
        if (!options.eventStore) throw new Error('A Chronicle event store is required');
        // An explicit policy wins. Otherwise store a read model class where the application's storage integration reads
        // it, and keep the identifier when the client knows no class or the integration does not read it, as the SDK
        // does without a policy.
        const readModelNamingPolicy: ReadModelNamingPolicy | undefined = options.readModelNamingPolicy ??
            (collectionName ? (identifier, readModelType) => readModelType ? collectionName(readModelType) ?? identifier : identifier : undefined);
        this.#owned = !options.client;
        this.#client = options.client ?? new ChronicleClient(ChronicleOptions.fromConnectionString(options.connectionString!, {
            clientArtifactsProvider: artifacts, discoveryPatterns: [], reactorResultHandler: reactorCommandResultHandler(server, options.eventStore),
            ...artifactActivator ? { artifactActivator } : {},
            ...readModelNamingPolicy ? { readModelNamingPolicy } : {}
        }));
        this.#rehearsals = new ChronicleRehearsals(namespace => this.#client.getEventStore(options.eventStore, namespace), async error => {
            if (!this.#disposed) await server().options.logger?.(error, '');
        });
    }

    /**
     * Resolves the selected event store in the namespace authorized by Arc: the tenant's namespace, addressed in the
     * rehearsal the work runs in (`acme~staging`), so whatever the work appends lands in the rehearsal and Chronicle records
     * the rehearsal on its event context. A rehearsal is registered with its merge setting before it is first used.
     */
    async getStore(context: ExecutionContext): Promise<IEventStore> {
        const production = RehearsalNamespaces.productionFor(context.tenantId);
        const rehearsal = context.rehearsal?.rehearsal;
        if (rehearsal === undefined) return this.#client.getEventStore(this.options.eventStore, production);
        await this.#rehearsals.ensureRegistered(production, rehearsal);
        return this.#client.getEventStore(this.options.eventStore, RehearsalNamespaces.for(production, rehearsal.name));
    }

    /** Resolves the production event store of the tenant the work runs for, whatever rehearsal it runs in. */
    getProductionStore(tenantId: string | undefined): Promise<IEventStore> {
        return this.#client.getEventStore(this.options.eventStore, RehearsalNamespaces.productionFor(tenantId));
    }

    /** Resolves the event store in a namespace, such as the production namespace of a rehearsal or branch the work runs in. */
    getStoreIn(namespace: string): Promise<IEventStore> {
        return this.#client.getEventStore(this.options.eventStore, namespace);
    }

    /** The registration of the application's rehearsals with Chronicle. */
    get rehearsals(): ChronicleRehearsals { return this.#rehearsals; }

    /**
     * Close only an integration-owned client, once. Arc disposes singletons after shutdown participants, including the
     * artifact activator, have stopped and drained, so the connection outlives every admitted delivery.
     */
    [Symbol.dispose](): void {
        if (this.#disposed) return;
        this.#disposed = true;
        if (this.#owned) this.#client.dispose();
    }
}
