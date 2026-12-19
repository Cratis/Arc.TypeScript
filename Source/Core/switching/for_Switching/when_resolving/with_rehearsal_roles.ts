// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { RehearsalRefusal } from '../../../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { switchingCaller, type SwitchingCaller } from '../../SwitchingCaller.js';
import type { SwitchingOptions } from '../../SwitchingOptions.js';
import { a_staging_rehearsal, headers, reader, tester } from '../given/a_staging_rehearsal.js';

should();
const staging = headers({ 'x-cratis-rehearsal': 'Staging' });
const accepted = (overridePermission: string) => ({ accepted: true, overridePermission });
const refused = (refusal: RehearsalRefusal) => ({ accepted: false, refusal });
// tess passes Staging's gates; her roles are not readable.
const unreadable: SwitchingCaller = switchingCaller({ id: 'tess', roles: 'Tester' as unknown as string[], isAuthenticated: true });
const cases: readonly [string, SwitchingOptions, boolean, SwitchingCaller, object][] = [
    ['a caller holding one of the roles', { allowRehearsalSwitching: true, rehearsalRoles: 'Developer, Tester' }, false, tester, accepted('narrow')],
    ['a caller holding none of the roles', { allowRehearsalSwitching: true, rehearsalRoles: 'Developer' }, false, tester, refused(RehearsalRefusal.NotPermitted)],
    ['a caller whose roles cannot be read', { allowRehearsalSwitching: true, rehearsalRoles: ['Tester'] }, false, unreadable, refused(RehearsalRefusal.NotPermitted)],
    ['roles only of blanks', { allowRehearsalSwitching: true, rehearsalRoles: ' , ' }, false, tester, accepted('narrow')],
    ['roles set to null', { allowRehearsalSwitching: true, rehearsalRoles: null as unknown as string }, false, tester, accepted('narrow')],
    ['a gate refusing a caller that holds the role', { allowRehearsalSwitching: true, rehearsalRoles: 'Reader' }, false, reader, refused(RehearsalRefusal.NotAvailable)],
    ['the lock closed for a caller that holds the role', { rehearsalRoles: 'Tester' }, false, tester, refused(RehearsalRefusal.SwitchingNotAllowed)],
    ['a Development host and a caller holding none of the roles', { rehearsalRoles: 'Developer' }, true, tester, accepted('widen')],
    ['the deprecated widen override permission', { allowRehearsalSwitching: true, overridePermission: 'widen', overrideRoles: 'Reader' }, false, tester, accepted('narrow')]
];

for (const [name, options, development, caller, expected] of cases) {
    describe(`when resolving a rehearsal with ${name}`, () => {
        let resolution: RehearsalResolution;
        beforeEach(async () => { resolution = await a_staging_rehearsal(options, development).resolve(staging, caller); });
        it('should decide as the gates and the roles say', () => resolution.should.include(expected));
    });
}

describe('when listing the rehearsals a caller holding none of the rehearsal roles may select', () => {
    let listed: object;
    beforeEach(async () => { listed = await a_staging_rehearsal({ allowRehearsalSwitching: true, rehearsalRoles: 'Developer' }).selectable(tester, 'Staging'); });
    it('should leave the rehearsal out and say it is forbidden', () => listed.should.deep.equal({ rehearsals: [], overridePermission: 'none', refusal: 'forbidden' }));
});

describe('when configuring rehearsal roles that cannot be read', () => {
    it('should refuse to start', () => (() => a_staging_rehearsal({ rehearsalRoles: 42 as unknown as string })).should.throw(/RehearsalRoles/));
});
