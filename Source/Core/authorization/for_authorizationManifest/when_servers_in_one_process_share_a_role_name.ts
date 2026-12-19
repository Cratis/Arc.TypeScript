// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, command, defineRole, roles, SystemOwnerRole, type AuthorizationManifest } from '../../index.js';
import type { FetchArcApplication } from '../../FetchArcApplication.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

class Support extends SystemOwnerRole {
    static description = 'Runs the service';
}

const supportOf = async (application: FetchArcApplication): Promise<{ status: number; operatorOnly?: boolean; systemOwner?: boolean }> => {
    const response = await application.fetch(new Request('http://localhost/.cratis/authorization'));
    if (response.status !== 200) return { status: response.status };
    const role = ((await response.json()) as AuthorizationManifest).roles.find(candidate => candidate.name === 'Support')!;
    return { status: response.status, operatorOnly: role.operatorOnly, systemOwner: role.systemOwner };
};

function referencingByName(): Promise<FetchArcApplication> {
    @command()
    @roles('Support')
    class Assist { handle() { /* No-op */ } }
    return new ArcApplicationBuilder({ environmentName: 'Development' }).add(Assist).build();
}

describe('when another server defines a role differently after a server referencing it by name started', () => {
    const applications: FetchArcApplication[] = [];
    let before: Awaited<ReturnType<typeof supportOf>>;
    let after: Awaited<ReturnType<typeof supportOf>>;
    beforeEach(async () => {
        defineRole('Support', { operatorOnly: true });
        applications.push(await referencingByName());
        before = await supportOf(applications[0]!);
        const other = defineRole('Support');
        @command()
        @roles(other)
        class Escalate { handle() { /* No-op */ } }
        applications.push(await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Escalate).build());
        after = await supportOf(applications[0]!);
    });
    afterEach(async () => {
        await Promise.all(applications.splice(0).map(application => application.dispose()));
        resetDeclaredRoles();
    });
    it('should keep serving the manifest it started with', () => after.should.deep.equal(before));
    it('should keep the operator restriction', () => after.operatorOnly!.should.be.true);
});

describe('when another server uses a role class with the name a server references by name', () => {
    const applications: FetchArcApplication[] = [];
    let support: Awaited<ReturnType<typeof supportOf>>;
    beforeEach(async () => {
        @command()
        @roles(Support)
        class Suspend { handle() { /* No-op */ } }
        applications.push(await new ArcApplicationBuilder({ environmentName: 'Development' }).add(Suspend).build());
        applications.push(await referencingByName());
        support = await supportOf(applications[1]!);
    });
    afterEach(async () => {
        await Promise.all(applications.splice(0).map(application => application.dispose()));
        resetDeclaredRoles();
    });
    it('should serve the manifest', () => support.status.should.equal(200));
    it('should not take the other server’s declaration', () => support.systemOwner!.should.be.false);
});
