// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { productionRehearsalContext, Rehearsals, Severity } from '@cratis/arc.core';
import type { ArcServer, ExecutionContext } from '@cratis/arc.core';
import type { IChronicleClient, IEventStore } from '@cratis/chronicle';
import { ChronicleArtifacts } from '../../ChronicleArtifacts.js';
import { ChronicleRuntime } from '../../ChronicleRuntime.js';

/** A Chronicle client double recording the namespaces opened and the rehearsals registered. */
export class a_runtime_with_rehearsals {
    readonly rehearsals = new Rehearsals([{ name: 'Staging', chronicle: { allowMerge: true } }, { name: 'Demo' }]);
    readonly opened: string[] = [];
    readonly registered: { namespace: string; rehearsal: string; allowMerge: boolean }[] = [];
    readonly reported: unknown[] = [];
    failRegistrations = 0;
    readonly runtime: ChronicleRuntime;

    constructor() {
        const store = (namespace: string): IEventStore => ({
            namespace: { value: namespace },
            branches: { registerRehearsal: (rehearsal: string, allowMerge?: boolean) => {
                if (this.failRegistrations > 0) { this.failRegistrations--; return Promise.reject(new Error('unreachable')); }
                this.registered.push({ namespace, rehearsal, allowMerge: allowMerge === true });
                return Promise.resolve();
            } }
        }) as unknown as IEventStore;
        const client = { getEventStore: (_: string, namespace: string) => { this.opened.push(namespace); return Promise.resolve(store(namespace)); } };
        const server = { options: { logger: (error: unknown) => { this.reported.push(error); } } } as unknown as ArcServer;
        this.runtime = new ChronicleRuntime({ client: client as unknown as IChronicleClient, eventStore: 'Orders' }, new ChronicleArtifacts(), () => server);
    }

    context(tenantId: string | undefined, rehearsal?: string): ExecutionContext {
        return { correlationId: 'c', principal: undefined, tenantId, signal: new AbortController().signal, allowedSeverity: Severity.Warning,
            rehearsal: rehearsal === undefined ? productionRehearsalContext : { ...productionRehearsalContext, rehearsal: this.rehearsals.get(rehearsal) } };
    }
}
