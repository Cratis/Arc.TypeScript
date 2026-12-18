// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, authorizationManifest, command, defineRole, defineSystemOwnerRole, roles } from '../../index.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

const startServer = async (): Promise<void> => {
    @command()
    @roles('Support')
    class Assist { handle() { /* No-op */ } }
    const application = await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Assist).build();
    await application.dispose();
};
const startServerListingIt = async (): Promise<void> => {
    @command()
    class Assist { handle() { /* No-op */ } }
    const application = await new ArcApplicationBuilder({ environmentName: 'Development', roles: ['Support'] }).add(Assist).build();
    await application.dispose();
};
const buildManifest = (): Promise<void> => {
    authorizationManifest([{ kind: 'command', name: 'Assist', authorization: { roles: ['Support'] } }]);
    return Promise.resolve();
};

for (const { when, attempt } of [{ when: 'starting a server', attempt: startServer }, { when: 'starting a server listing it in its roles', attempt: startServerListingIt }, { when: 'building the manifest', attempt: buildManifest }]) {
    for (const { field, conflictingRole } of [
        { field: 'operator restriction', conflictingRole: () => defineRole('Support', { description: 'Helps customers', operatorOnly: true }) },
        { field: 'system owner marker', conflictingRole: () => defineSystemOwnerRole('Support', { description: 'Helps customers' }) }
    ]) {
        describe(`when ${when} that references by name a role declared twice with a different ${field}`, () => {
            let failure: unknown;
            beforeEach(async () => {
                defineRole('Support', { description: 'Helps customers' });
                conflictingRole();
                try { await attempt(); } catch (error) { failure = error; }
            });
            afterEach(() => resetDeclaredRoles());
            it('should refuse to choose a declaration', () => (failure instanceof Error).should.be.true);
            it('should name the role', () => (failure as Error).message.should.contain('Support'));
        });
    }
}
