// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { branches_of_a_tenant } from '../given/branches_of_a_tenant.js';

describe('when starting a branch and the work runs in a rehearsal', () => {
    let given: branches_of_a_tenant;
    beforeEach(async () => {
        given = new branches_of_a_tenant();
        await given.branchesIn('acme~staging', given.context('Staging')).start('Simulation', 'simulation-1', given.lease, { tags: ['pricing'] });
    });
    it('should start a branch of the rehearsal in the production namespace', () =>
        given.started.should.deep.equal([{ name: 'Simulation', id: 'simulation-1', lease: given.lease, options: { tags: ['pricing'], rehearsal: 'Staging' } }]));
    it('should open the production namespace, where Chronicle keeps the catalog', () => given.opened.should.deep.equal(['acme']));
});
