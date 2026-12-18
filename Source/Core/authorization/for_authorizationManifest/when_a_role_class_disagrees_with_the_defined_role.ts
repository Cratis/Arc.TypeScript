// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, command, defineSystemOwnerRole, Role, roles, type RoleReference } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

class Support extends Role {
    static description = 'Helps customers';
}

for (const { shape, declared, references } of [
    { shape: 'lists the class in its roles and decorates by name', declared: [Support] as RoleReference[], references: ['Support'] as RoleReference[] },
    { shape: 'decorates with the class and the name together', declared: [] as RoleReference[], references: [Support, 'Support'] as RoleReference[] }
]) {
    describe(`when a server ${shape} while defineRole says otherwise`, () => {
        let failure: unknown;
        beforeEach(async () => {
            defineSystemOwnerRole('Support', { description: 'Helps customers' });
            @command()
            @roles(...references)
            class Assist { handle() { /* No-op */ } }
            try {
                const application = await new ArcApplicationBuilder({ environmentName: 'Development', roles: declared }).add(Assist).build();
                await application.dispose();
            } catch (error) { failure = error; }
        });
        afterEach(() => resetDeclaredRoles());
        it('should refuse to start', () => (failure instanceof Error).should.be.true);
        it('should name the role', () => (failure as Error).message.should.contain('Support'));
    });
}
