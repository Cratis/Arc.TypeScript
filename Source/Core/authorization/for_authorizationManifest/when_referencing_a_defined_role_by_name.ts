// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, authorize, command, defineRole, defineSystemOwnerRole, roles, type AuthorizationManifest } from '../../index.js';
import type { FetchArcApplication } from '../../FetchArcApplication.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

function build(): Promise<FetchArcApplication> {
    defineRole('Support', { description: 'Helps customers', carries: ['Reader'], operatorOnly: true });
    defineSystemOwnerRole('Owner', { description: 'Runs the service' });
    defineRole('Archivist', { description: 'Keeps records', operatorOnly: true });
    @command()
    @roles('Support')
    class Assist { handle() { /* No-op */ } }
    @command()
    @authorize({ roles: ['Owner'] })
    class Suspend { handle() { /* No-op */ } }
    return new ArcApplicationBuilder({ environmentName: 'Development', roles: ['Archivist'] }).add(Assist).add(Suspend).build();
}

describe('when an application references roles declared with defineRole by name', () => {
    let application: FetchArcApplication;
    let manifest: AuthorizationManifest;
    beforeEach(async () => {
        application = await build();
        manifest = await (await application.fetch(new Request('http://localhost/.cratis/authorization'))).json();
    });
    afterEach(async () => {
        await application.dispose();
        resetDeclaredRoles();
    });
    const role = (name: string) => manifest.roles.find(candidate => candidate.name === name)!;
    it('should keep the operator restriction', () => role('Support').operatorOnly.should.be.true);
    it('should keep what the role is for', () => role('Support').description.should.equal('Helps customers'));
    it('should keep what the role carries', () => [...role('Support').carries].should.deep.equal(['Reader']));
    it('should keep the system owner marker', () => role('Owner').systemOwner.should.be.true);
    it('should keep the declaration of a role the application lists by name', () => role('Archivist').operatorOnly.should.be.true);
});
