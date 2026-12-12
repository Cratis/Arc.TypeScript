// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { loadConfiguration } from '../loadConfiguration.js';
import type { CratisConfiguration } from '../loadConfiguration.js';

describe('when binding switching settings using .NET configuration paths', () => {
    let settings: CratisConfiguration;
    beforeEach(() => {
        settings = loadConfiguration('/nonexistent/appsettings.json', {
            Cratis__Arc__Switching__AllowTenantSwitching: 'true',
            Cratis__Arc__Switching__AllowRehearsalSwitching: 'True',
            Cratis__Arc__Switching__RehearsalRoles: 'Tester',
            Cratis__Arc__Switching__OverridePermission: 'Narrow',
            Cratis__Arc__Switching__OverrideRoles: 'Tester, Operator'
        });
    });
    it('should bind the locks, the roles and the override permission', () => settings.Cratis!.Arc!.switching!.should.deep.equal({
        allowTenantSwitching: true, allowRehearsalSwitching: true, rehearsalRoles: 'Tester', overridePermission: 'narrow', overrideRoles: 'Tester, Operator' }));
});
