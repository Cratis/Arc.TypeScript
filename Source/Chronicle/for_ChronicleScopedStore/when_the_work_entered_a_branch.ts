// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { currentReadModelOverlay } from '@cratis/arc.core';
import type { CommandResult } from '@cratis/arc.core';
import type { IEventStore } from '@cratis/chronicle';
import { given } from '../given.js';
import { ChronicleBranches } from '../index.js';
import { aBranch } from '../rehearsals/for_ChronicleBranches/given/branches_of_a_tenant.js';
import { a_delivery_store } from './given/a_delivery_store.js';

describe('when the work entered a branch', given(a_delivery_store, context => {
    let result: CommandResult;
    let suffixes: readonly string[];
    let foreign: unknown;
    beforeEach(async () => {
        await context.build();
        context.runtimeStore.resolves(context.store);
        const store = { ...context.store, namespace: { value: `${context.tenant}~main~hrjj3msa7y` } } as unknown as IEventStore;
        const execution = context.context();
        const scope = context.application.server.services.createScope(execution);
        try {
            const branches = await scope.resolve(ChronicleBranches);
            result = await branches.enter(aBranch(store.namespace.value, 'Main', store), () => {
                suffixes = currentReadModelOverlay().suffixes;
                return context.application.server.executeCommand('ShipOrder', { id: 'order-1' }, execution);
            });
            foreign = await branches.enter(aBranch('tenant-b~main~hrjj3msa7y', 'Main', store), () => undefined).catch((error: unknown) => error);
        } finally { await scope.dispose(); }
    });
    afterEach(() => context.dispose());

    it('should succeed', () => result.isSuccess.should.equal(true));
    it('should append to the branch', () => context.appendMany.calledOnce.should.equal(true));
    it('should not open the tenant\'s production event store for the command', () => context.runtimeStore.called.should.equal(false));
    it('should read the branch\'s read models', () => suffixes.should.deep.equal(['hrjj3msa7y']));
    it('should refuse to enter a branch of another tenant', () => (foreign as Error).message.should.contain('does not belong'));
}));
