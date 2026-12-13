// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { loadConfiguration } from '../loadConfiguration.js';
import type { CratisConfiguration } from '../loadConfiguration.js';

describe('when binding switching settings using .NET configuration paths', () => {
    let settings: CratisConfiguration;
    let reported: string[];
    beforeEach(() => {
        reported = [];
        settings = loadConfiguration('/nonexistent/appsettings.json', {
            Cratis__Arc__Switching__AllowTenantSwitching: 'true',
            Cratis__Arc__Switching__AllowRehearsalSwitching: 'True',
            Cratis__Arc__Switching__RehearsalRoles: 'Tester',
            Cratis__Arc__Switching__OverridePermission: 'Narrow'
        }, error => reported.push((error as Error).message));
    });
    it('should bind the locks', () => settings.Cratis!.Arc!.switching!.should.deep.equal({ allowTenantSwitching: true, allowRehearsalSwitching: true }));
    it('should report the removed role settings as unknown', () => reported.should.deep.equal([
        'Unknown Cratis configuration key: Cratis:Arc:switching:RehearsalRoles', 'Unknown Cratis configuration key: Cratis:Arc:switching:OverridePermission']));
});
