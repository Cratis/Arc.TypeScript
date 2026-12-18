// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, command, defineSystemOwnerRole, Role, roles } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

class Support extends Role {
    static description = 'Helps customers';
}

describe('when a server declares a role as a class and references it by name while defineRole says otherwise', () => {
    let failure: unknown;
    beforeEach(async () => {
        defineSystemOwnerRole('Support', { description: 'Helps customers' });
        @command()
        @roles('Support')
        class Assist { handle() { /* No-op */ } }
        try {
            const application = await new ArcApplicationBuilder({ environmentName: 'Development', roles: [Support] }).add(Assist).build();
            await application.dispose();
        } catch (error) { failure = error; }
    });
    afterEach(() => resetDeclaredRoles());
    it('should refuse to start', () => (failure instanceof Error).should.be.true);
    it('should name the role', () => (failure as Error).message.should.contain('Support'));
});
