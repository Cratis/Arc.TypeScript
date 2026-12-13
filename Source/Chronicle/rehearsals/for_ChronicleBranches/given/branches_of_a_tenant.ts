// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { productionRehearsalContext, Rehearsals, Severity } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import type { IEventStore } from '@cratis/chronicle';
import { BranchId, BranchLease, BranchName } from '@cratis/chronicle/branches';
import type { IBranch, IBranches, StartBranchOptions } from '@cratis/chronicle/branches';
import { EventSequenceNumber } from '@cratis/chronicle/eventSequences';
import { ChronicleBranches } from '../../ChronicleBranches.js';

/** A started branch as Chronicle reports it. */
export function aBranch(namespace: string, origin: string, store: IEventStore): IBranch {
    return { name: new BranchName('Simulation'), id: new BranchId('simulation-1'), origin, forkPoint: new EventSequenceNumber(42n),
        tags: [], lease: new BranchLease(1000, 1000), status: 0, started: new Date(), leaseExpires: new Date(),
        namespace: { value: namespace }, getEventStore: () => Promise.resolve(store) } as unknown as IBranch;
}

/** Branches of the tenant acme, whose work runs in production, a rehearsal or a branch. */
export class branches_of_a_tenant {
    readonly lease = new BranchLease(4 * 60 * 60 * 1000, 24 * 60 * 60 * 1000);
    readonly started: { name: unknown; id: unknown; lease: BranchLease; options: StartBranchOptions | undefined }[] = [];
    readonly opened: string[] = [];
    readonly productionBranches = { start: (name: unknown, id: unknown, lease: BranchLease, options?: StartBranchOptions) => {
        this.started.push({ name, id, lease, options });
        return Promise.resolve(aBranch('acme~main~hrjj3msa7y', 'Main', this.store('acme~main~hrjj3msa7y')));
    } } as unknown as IBranches;

    store(namespace: string): IEventStore {
        return { name: { value: 'Orders' }, namespace: { value: namespace },
            branches: namespace === 'acme' ? this.productionBranches : undefined } as unknown as IEventStore;
    }

    context(rehearsal?: string, tenantId = 'acme'): ExecutionContext {
        return { correlationId: 'c', principal: undefined, tenantId, signal: new AbortController().signal, allowedSeverity: Severity.Warning,
            rehearsal: rehearsal === undefined ? productionRehearsalContext
                : { ...productionRehearsalContext, rehearsal: new Rehearsals([{ name: 'Staging' }]).get(rehearsal) } };
    }

    /** The branches of work that runs in a namespace. */
    branchesIn(namespace: string, context = this.context()): ChronicleBranches {
        return new ChronicleBranches({
            getStore: () => Promise.resolve(this.store(namespace)),
            getStoreIn: production => { this.opened.push(production); return Promise.resolve(this.store(production)); }
        }, context);
    }
}
