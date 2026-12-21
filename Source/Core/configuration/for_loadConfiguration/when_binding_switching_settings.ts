// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { loadConfiguration } from '../loadConfiguration.js';
import type { CratisConfiguration } from '../loadConfiguration.js';

describe('when binding switching settings using .NET configuration paths', () => {
    let settings: CratisConfiguration;
    let listed: CratisConfiguration;
    let reported: string[];
    beforeEach(() => {
        reported = [];
        settings = loadConfiguration('/nonexistent/appsettings.json', {
            Cratis__Arc__Switching__AllowTenantSwitching: 'true',
            Cratis__Arc__Switching__AllowRehearsalSwitching: 'True',
            Cratis__Arc__Switching__RehearsalRoles: 'Tester, Developer',
            Cratis__Arc__Switching__OverridePermission: 'Narrow',
            Cratis__Arc__Switching__OverrideRoles: 'Reader'
        }, error => reported.push((error as Error).message));
        listed = loadConfiguration('/nonexistent/appsettings.json', {
            Cratis__Arc__Switching__RehearsalRoles__0: 'Tester',
            Cratis__Arc__Switching__RehearsalRoles__1: 'Developer'
        }, error => reported.push((error as Error).message));
    });
    it('should bind the locks and the deprecated settings', () => settings.Cratis!.Arc!.switching!.should.deep.equal({ allowTenantSwitching: true,
        allowRehearsalSwitching: true, rehearsalRoles: 'Tester, Developer', overridePermission: 'Narrow', overrideRoles: 'Reader' }));
    it('should bind the rehearsal roles as a list', () => listed.Cratis!.Arc!.switching!.should.deep.equal({ rehearsalRoles: ['Tester', 'Developer'] }));
    it('should report none of them as unknown', () => reported.should.deep.equal([]));
});
