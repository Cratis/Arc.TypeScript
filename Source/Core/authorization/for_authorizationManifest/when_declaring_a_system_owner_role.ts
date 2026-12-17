// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { authorizationManifest, defineRole, defineSystemOwnerRole, SystemOwnerRole } from '../../index.js';
import { resetDeclaredRoles as reset } from '../roleDeclarations.js';

class Staff extends SystemOwnerRole {
    static description = 'Runs the service';
}

describe('when declaring a system owner role', () => {
    let manifest: ReturnType<typeof authorizationManifest>;
    let refused: unknown;
    beforeEach(() => {
        reset();
        defineSystemOwnerRole('Support', { description: 'Helps customers' });
        defineRole('Reader');
        manifest = authorizationManifest([], [Staff]);
        try { defineRole('Support', { description: 'Helps customers' }); } catch (error) { refused = error; }
    });
    afterEach(() => reset());
    const owner = (name: string) => manifest.roles.find(role => role.name === name)!.systemOwner;
    it('should mark a role declared as a value', () => owner('Support').should.be.true);
    it('should mark a role declared as a class', () => owner('Staff').should.be.true);
    it('should leave the other roles unmarked', () => owner('Reader').should.be.false);
    it('should refuse the same role declared again without the marker', () => (refused instanceof Error).should.be.true);
});
