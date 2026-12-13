// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { enterReadModelOverlay } from '@cratis/arc.core';
import type { ExecutionContext } from '@cratis/arc.core';
import type { IEventStore } from '@cratis/chronicle';
import { BranchesNotSupported, isBranchNamespace } from '@cratis/chronicle/branches';
import type { BranchId, BranchLease, BranchName, IBranch, IBranches, RehearsalName, StartBranchOptions } from '@cratis/chronicle/branches';
import type { EventSequenceNumber } from '@cratis/chronicle/eventSequences';
import type { Guid } from '@cratis/fundamentals';
import { BranchCannotStartInABranch } from './BranchCannotStartInABranch.js';
import { branchReadModelOverlay } from './branchReadModelOverlay.js';
import { runInBranch } from './enteredBranch.js';
import { RehearsalNamespaces } from './RehearsalNamespaces.js';

/** Where the branches get the event store of the current work and of another namespace from. */
export interface ChronicleBranchStores {
    /** The event store of the current work: production's, a rehearsal's or a branch's. */
    getStore(context: ExecutionContext): Promise<IEventStore>;
    /** The event store in a namespace. */
    getStoreIn(namespace: string): Promise<IEventStore>;
}

/**
 * The branches an application works with, as Arc on .NET's `IBranches`: those of the tenant's production namespace, where
 * Chronicle keeps the catalog of rehearsals and branches. A branch started while the work runs in a rehearsal is a branch
 * of that rehearsal and sees the rehearsal, not production. Work running in a branch cannot start another branch. A caller
 * never selects a branch: Arc ignores the `x-cratis-branch` header, and only application code enters a branch, with
 * {@link ChronicleBranches.enter}.
 */
export class ChronicleBranches implements IBranches {
    constructor(private readonly stores: ChronicleBranchStores, private readonly context: ExecutionContext) { }

    /** @inheritdoc */
    async registerRehearsal(rehearsal: string | RehearsalName, allowMerge = false): Promise<void> {
        await (await this.production()).registerRehearsal(rehearsal, allowMerge);
    }

    /**
     * Start a branch, held by a lease the application supplies; there is no default lease. Without a rehearsal in the
     * options, the branch is started from the rehearsal the work runs in, or from production.
     * @throws {@link BranchCannotStartInABranch} when the work runs in a branch.
     */
    async start(name: string | BranchName, id: string | Guid | BranchId, lease: BranchLease, options: StartBranchOptions = {}): Promise<IBranch> {
        const current = await this.stores.getStore(this.context);
        const namespace = current.namespace.value;
        if (isBranchNamespace(namespace)) throw new BranchCannotStartInABranch(String(typeof name === 'string' ? name : name.value), namespace);
        const rehearsal = options.rehearsal ?? this.rehearsalOf(namespace);
        return (await this.production(current)).start(name, id, lease, { ...options, ...rehearsal === undefined ? {} : { rehearsal } });
    }

    /** @inheritdoc */
    async get(name: string | BranchName, id: string | Guid | BranchId): Promise<IBranch | undefined> {
        return (await this.production()).get(name, id);
    }

    /** @inheritdoc */
    async getOpen(name: string | BranchName): Promise<IBranch[]> {
        return (await this.production()).getOpen(name);
    }

    /** @inheritdoc */
    async forRehearsal(rehearsal: string | RehearsalName): Promise<IEventStore> {
        return (await this.production()).forRehearsal(rehearsal);
    }

    /** @inheritdoc */
    async mergeRehearsal(rehearsal: string | RehearsalName, events?: Iterable<EventSequenceNumber | bigint | number>): Promise<void> {
        await (await this.production()).mergeRehearsal(rehearsal, events);
    }

    /**
     * Run work in a branch: what Arc appends to Chronicle for the work, its commands included, goes to the branch, and its
     * read models read the branch on top of its origin, production as it was at the fork point for a branch of production
     * and the rehearsal as it is now for a branch of a rehearsal.
     * @param branch - The branch, of the tenant the work runs for.
     * @param work - The work; what it starts, awaited or not, runs in the branch.
     * @throws when the branch belongs to another tenant.
     */
    async enter<T>(branch: IBranch, work: () => T | Promise<T>): Promise<T> {
        const production = RehearsalNamespaces.productionFor(this.context.tenantId);
        if (RehearsalNamespaces.productionOf(branch.namespace.value) !== production)
            throw new Error(`The branch ${branch.namespace.value} does not belong to the namespace ${production} the work runs in`);
        const store = await branch.getEventStore();
        return runInBranch({ branch, store }, () => enterReadModelOverlay(branchReadModelOverlay(branch), work));
    }

    private rehearsalOf(namespace: string): string | undefined {
        const physical = RehearsalNamespaces.rehearsalOf(namespace);
        if (physical === undefined) return undefined;
        const declared = this.context.rehearsal?.rehearsal?.name;
        return declared?.toLowerCase() === physical ? declared : physical;
    }

    private async production(current?: IEventStore): Promise<IBranches> {
        const store = current ?? await this.stores.getStore(this.context);
        const production = RehearsalNamespaces.productionOf(store.namespace.value);
        const productionStore = production === store.namespace.value ? store : await this.stores.getStoreIn(production);
        if (!productionStore.branches) throw new BranchesNotSupported(productionStore.name.value);
        return productionStore.branches;
    }
}
