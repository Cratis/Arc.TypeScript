// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, command, defineRole, roles } from '../../index.js';
import { resetDeclaredRoles } from '../../authorization/roleDeclarations.js';

describe('when declaring conflicting roles and building the application', () => {
    let failure: unknown;

    beforeEach(async () => {
        @command()
        @roles(defineRole('Maintainer', { description: 'Maintains' }))
        class Rename { handle() { /* No-op */ } }
        @command()
        @roles(defineRole('Maintainer', { description: 'Maintains everything' }))
        class Remove { handle() { /* No-op */ } }
        try {
            const application = await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Rename).add(Remove).build();
            await application.dispose();
        } catch (error) { failure = error; }
    });
    afterEach(() => resetDeclaredRoles());

    it('should refuse to start', () => (failure instanceof Error).should.be.true);
    it('should name the conflicting role', () => (failure as Error).message.should.contain("'Maintainer'"));
});
