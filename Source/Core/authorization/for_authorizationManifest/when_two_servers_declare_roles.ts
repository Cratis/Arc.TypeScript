// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { ArcApplicationBuilder, command, defineRole, roles, type AuthorizationManifest } from '../../index.js';
import type { FetchArcApplication } from '../../FetchArcApplication.js';
import { resetDeclaredRoles } from '../roleDeclarations.js';

function build(region: string, maintainerName: string, operatorOnly: boolean): Promise<FetchArcApplication> {
    const maintainer = defineRole(maintainerName, { operatorOnly });
    @command()
    @roles(maintainer)
    @roles('Auditor')
    class Rename { handle() { /* No-op */ } }
    return new ArcApplicationBuilder({ environmentName: 'Development', roles: [defineRole(`${region}Reader`)] }).add(Rename).build();
}

for (const conflicting of [false, true]) {
    describe(`when requesting manifests from two servers with ${conflicting ? 'conflicting' : 'different'} role declarations`, () => {
        const regions = ['North', 'South'];
        const maintainerNames = regions.map(region => conflicting ? 'Maintainer' : `${region}Maintainer`);
        const applications: FetchArcApplication[] = [];
        let statuses: number[];
        let manifests: AuthorizationManifest[];

        beforeEach(async () => {
            for (const [index, region] of regions.entries()) applications.push(await build(region, maintainerNames[index]!, index === 0));
            const responses = await Promise.all(applications.map(application => application.fetch(new Request('http://localhost/.cratis/authorization'))));
            statuses = responses.map(response => response.status);
            manifests = await Promise.all(responses.map(response => response.json()));
        });
        afterEach(async () => {
            await Promise.all(applications.splice(0).map(application => application.dispose()));
            resetDeclaredRoles();
        });

        it('should serve both manifests', () => statuses.should.deep.equal([200, 200]));
        it('should only list declared and referenced roles from the responding server', () => {
            manifests.map(manifest => manifest.roles.map(role => role.name)).should.deep.equal(
                regions.map((region, index) => ['Auditor', maintainerNames[index]!, `${region}Reader`].sort()));
        });
        it('should describe the decorated role using the responding server’s declaration', () => {
            manifests.map((manifest, index) => manifest.roles.find(role => role.name === maintainerNames[index])?.operatorOnly)
                .should.deep.equal([true, false]);
        });
    });
}
