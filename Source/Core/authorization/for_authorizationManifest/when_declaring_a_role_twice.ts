// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { defineRole } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

describe('when declaring a role twice differently', () => {
    let failure: Error | undefined;
    beforeEach(() => {
        resetDeclaredRoles();
        defineRole('Reader', { description: 'Reads' });
        try { defineRole('Reader', { description: 'Reads more' }); } catch (error) { failure = error as Error; }
    });
    afterEach(() => resetDeclaredRoles());
    it('should refuse', () => (failure?.message ?? '').should.contain("'Reader' is declared more than once"));
});
