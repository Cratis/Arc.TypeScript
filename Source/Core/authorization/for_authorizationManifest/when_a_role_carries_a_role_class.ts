// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, command, defineRole, Role, roles, type AuthorizationManifest, type RoleReference } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

class Support extends Role {
    static description = 'Helps customers';
    static operatorOnly = true;
}

class Lead extends Role {
    static carries: readonly RoleReference[] = [Support];
}

class Pair extends Role {
    static carries: readonly RoleReference[] = [Lead];
}

for (const { shape, carrier } of [
    { shape: 'a role class', carrier: (): RoleReference => Lead },
    { shape: 'a role defined with defineRole', carrier: (): RoleReference => defineRole('Boss', { carries: [Support] }) },
    { shape: 'a role class carried by another', carrier: (): RoleReference => Pair }
]) {
    describe(`when ${shape} carries a role class that another operation references by name`, () => {
        let manifest: AuthorizationManifest;
        beforeEach(async () => {
            @command()
            @roles(carrier())
            class Escalate { handle() { /* No-op */ } }
            @command()
            @roles('Support')
            class Assist { handle() { /* No-op */ } }
            const application = await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Escalate).add(Assist).build();
            manifest = await (await application.fetch(new Request('http://localhost/.cratis/authorization'))).json();
            await application.dispose();
        });
        afterEach(() => resetDeclaredRoles());
        const support = () => manifest.roles.find(role => role.name === 'Support')!;
        it('should keep the operator restriction of the carried class', () => support().operatorOnly.should.be.true);
        it('should keep what the carried class is for', () => support().description.should.equal('Helps customers'));
    });
}

describe('when a role defined with defineRole carries a role class no operation names', () => {
    let manifest: AuthorizationManifest;
    beforeEach(async () => {
        defineRole('Boss', { carries: [Support] });
        @command()
        @roles('Boss')
        class Escalate { handle() { /* No-op */ } }
        const application = await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Escalate).build();
        manifest = await (await application.fetch(new Request('http://localhost/.cratis/authorization'))).json();
        await application.dispose();
    });
    afterEach(() => resetDeclaredRoles());
    it('should list the carried class with its declaration', () => manifest.roles.find(role => role.name === 'Support')!.operatorOnly.should.be.true);
});

describe('when a carried role class disagrees with the role defined by its name', () => {
    let failure: unknown;
    beforeEach(async () => {
        defineRole('Support', { description: 'Something else' });
        @command()
        @roles(Lead)
        class Escalate { handle() { /* No-op */ } }
        @command()
        @roles('Support')
        class Assist { handle() { /* No-op */ } }
        try {
            const application = await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Escalate).add(Assist).build();
            await application.dispose();
        } catch (error) { failure = error; }
    });
    afterEach(() => resetDeclaredRoles());
    it('should refuse to start', () => (failure as Error).message.should.contain('Support'));
});
