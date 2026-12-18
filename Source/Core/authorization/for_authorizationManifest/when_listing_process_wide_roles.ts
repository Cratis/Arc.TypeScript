// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { defineRole } from '../../index.js';
import { declaredRoles, resetDeclaredRoles } from '../roleDeclarations.js';

describe('when listing the process-wide roles after two applications declare one differently', () => {
    let names: string[];
    beforeEach(() => {
        defineRole('Support', { description: 'Helps customers' });
        defineRole('Support', { description: 'Helps partners' });
        defineRole('Auditor');
        names = declaredRoles().map(role => role.name);
    });
    afterEach(() => resetDeclaredRoles());
    it('should list each role once, by name', () => names.should.deep.equal(['Auditor', 'Support']));
});
