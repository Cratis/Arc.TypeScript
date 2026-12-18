// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { defineRole, Role, authorizationManifest } from '../../index.js';
import { resetDeclaredRoles as reset } from '../roleDeclarations.js';

class Maintainer extends Role {
    static description = 'Runs the workspace';
    static carries = ['Reader'];
}

describe('when building the authorization manifest', () => {
    let manifest: ReturnType<typeof authorizationManifest>;
    beforeEach(() => {
        reset();
        const reader = defineRole('Reader', { description: 'Reads the workspace' });
        manifest = authorizationManifest([
            { kind: 'command', name: 'Rename', namespace: 'Workspaces', authorization: { authenticated: true, roles: [Maintainer.name, 'Auditor'] } },
            { kind: 'query', name: 'Details', namespace: 'Workspaces', authorization: { anonymous: true } },
            { kind: 'query', name: 'Hidden', internal: true, authorization: { roles: ['Secret'] } }
        ], [Maintainer, reader]);
    });
    afterEach(() => reset());
    it('should list the declared roles and every role an operation names, by name', () => manifest.roles.map(role => role.name).should.deep.equal(['Auditor', 'Maintainer', 'Reader']));
    it('should say what a class role is for', () => manifest.roles[1]!.description.should.equal('Runs the workspace'));
    it('should say what a role carries', () => [...manifest.roles[1]!.carries].should.deep.equal(['Reader']));
    it('should say nothing of a role no one declared', () => manifest.roles[0]!.description.should.equal(''));
    it('should leave out the operations that are built in', () => manifest.operations.should.have.length(2));
    it('should name the roles an operation requires', () => [...manifest.operations[0]!.roles].should.deep.equal(['Auditor', 'Maintainer']));
    it('should say an operation allows anonymous callers', () => manifest.operations[1]!.allowsAnonymous.should.be.true);
    it('should order operations by kind then name', () => manifest.operations.map(operation => operation.kind).should.deep.equal(['Command', 'Query']));
});
