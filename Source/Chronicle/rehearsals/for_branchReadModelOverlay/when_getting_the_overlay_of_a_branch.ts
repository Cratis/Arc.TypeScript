// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { IEventStore } from '@cratis/chronicle';
import { branchReadModelOverlay, branchSuffixFor } from '../branchReadModelOverlay.js';
import { aBranch } from '../for_ChronicleBranches/given/branches_of_a_tenant.js';

const store = {} as IEventStore;

describe('when deriving the suffix of a branch', () => {
    // Chronicle's own vectors: SHA-256 of "a" starts with ca978112ca1bbdca, whose first 50 bits in lowercase base32 are zklycewkdo.
    it('should derive Chronicle\'s suffix for a', () => branchSuffixFor('a').should.equal('zklycewkdo'));
    it('should derive Chronicle\'s suffix for a named branch', () => branchSuffixFor('simulation-1').should.equal('hrjj3msa7y'));
});

describe('when getting the read model overlay of a branch of production', () => {
    const overlay = branchReadModelOverlay(aBranch('acme~main~hrjj3msa7y', 'Main', store));
    it('should read the branch on top of production', () => overlay.suffixes.should.deep.equal(['hrjj3msa7y']));
    it('should read production as it was at the fork point', () => overlay.forkPoint!.should.equal(42n));
});

describe('when getting the read model overlay of a branch of a rehearsal', () => {
    const overlay = branchReadModelOverlay(aBranch('acme~staging~hrjj3msa7y', 'Staging', store));
    it('should read the branch, then the rehearsal, then production', () => overlay.suffixes.should.deep.equal(['staging~hrjj3msa7y', 'staging']));
    it('should read the rehearsal as it is now', () => (overlay.forkPoint === undefined).should.equal(true));
});
