// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { authorizationManifest, defineRole, defineSystemOwnerRole } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

for (const { field, conflictingRole } of [
    { field: 'description', conflictingRole: () => defineRole('Reader', { description: 'Reads more' }) },
    { field: 'system owner marker', conflictingRole: () => defineSystemOwnerRole('Reader', { description: 'Reads' }) }
]) {
    describe(`when a server declares a role twice with a different ${field}`, () => {
        let failure: unknown;
        beforeEach(() => {
            const declared = [defineRole('Reader', { description: 'Reads' }), conflictingRole()];
            try { authorizationManifest([], declared); } catch (error) { failure = error; }
        });
        afterEach(() => resetDeclaredRoles());
        it('should refuse to publish an ambiguous role', () => (failure instanceof Error).should.be.true);
    });
}
