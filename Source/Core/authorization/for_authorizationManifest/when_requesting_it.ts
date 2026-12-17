// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { z } from 'zod';
import { ArcServer, defineCommand, defineRole } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

describe('when requesting the authorization endpoint', () => {
    let body: { roles: { name: string; operatorOnly: boolean }[]; operations: { name: string; roles: string[] }[] };
    let status: number;
    beforeEach(async () => {
        resetDeclaredRoles();
        const maintainer = defineRole('Maintainer', { operatorOnly: true });
        const server = new ArcServer({ environmentName: 'Development', roles: [maintainer],
            commands: [defineCommand({ name: 'Rename', namespace: 'Workspaces', schema: z.object({}), authorization: { authenticated: true, roles: ['Maintainer'] }, handle: () => undefined })] });
        try {
            const response = (await server.handle(new Request('http://localhost/.cratis/authorization')))!;
            status = response.status;
            body = await response.json();
        } finally { await server.dispose(); }
    });
    afterEach(() => resetDeclaredRoles());
    it('should answer', () => status.should.equal(200));
    it('should serve the declared roles', () => body.roles.should.deep.equal([{ name: 'Maintainer', description: '', carries: [], operatorOnly: true, systemOwner: false }]));
    it('should serve what the operations require', () => body.operations.should.deep.equal([{ kind: 'Command', name: 'Workspaces.Rename', roles: ['Maintainer'], policies: [], scopes: [], allowsAnonymous: false }]));
});
