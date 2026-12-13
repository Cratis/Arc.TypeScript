// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { BranchCannotStartInABranch } from '../../BranchCannotStartInABranch.js';
import { branches_of_a_tenant } from '../given/branches_of_a_tenant.js';

describe('when starting a branch and the work runs in a branch', () => {
    let given: branches_of_a_tenant;
    let error: unknown;
    beforeEach(async () => {
        given = new branches_of_a_tenant();
        error = await given.branchesIn('acme~main~hrjj3msa7y').start('Simulation', 'simulation-2', given.lease).catch((failure: unknown) => failure);
    });
    it('should refuse, as Chronicle has no branch on a branch', () => error!.should.be.instanceOf(BranchCannotStartInABranch));
    it('should start nothing', () => given.started.should.be.empty);
});
