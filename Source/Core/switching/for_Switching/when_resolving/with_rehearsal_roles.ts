// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { RehearsalRefusal } from '../../../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { switchingCaller, type SwitchingCaller } from '../../SwitchingCaller.js';
import type { SwitchingOptions } from '../../SwitchingOptions.js';
import type { SwitchingStatus } from '../../SwitchingStatus.js';
import { a_staging_rehearsal, headers, reader, tester } from '../given/a_staging_rehearsal.js';

should();
const staging = headers({ 'x-cratis-rehearsal': 'Staging' });
const accepted = (overridePermission: string) => ({ accepted: true, overridePermission });
const refused = (refusal: RehearsalRefusal) => ({ accepted: false, refusal });
// tess passes Staging's gates; her roles are not readable.
const unreadable: SwitchingCaller = switchingCaller({ id: 'tess', roles: 'Tester' as unknown as string[], isAuthenticated: true });
// tess again, with one role that is not a string among her roles.
const mixed: SwitchingCaller = switchingCaller({ id: 'tess', roles: ['Tester', 5] as unknown as string[], isAuthenticated: true });
// Lists whose iterator hides their entries: they are read by index.
const hiding = <T>(entries: T[], shown: T[]): T[] => Object.assign(entries, { [Symbol.iterator]: () => shown[Symbol.iterator]() });
const hidden: SwitchingCaller = switchingCaller({ id: 'tess', roles: hiding(['Tester', 5] as unknown as string[], ['Tester']), isAuthenticated: true });
const onBehalf: SwitchingCaller = switchingCaller({ id: 'tess', roles: ['Tester'], isAuthenticated: true,
    actor: { id: 'support', roles: ['support'], isAuthenticated: true } });
const cases: readonly [string, SwitchingOptions, boolean, SwitchingCaller, object][] = [
    ['a caller holding one of the roles', { allowRehearsalSwitching: true, rehearsalRoles: 'Developer, Tester' }, false, tester, accepted('narrow')],
    ['a caller holding none of the roles', { allowRehearsalSwitching: true, rehearsalRoles: 'Developer' }, false, tester, refused(RehearsalRefusal.NotPermitted)],
    ['a caller whose roles cannot be read', { allowRehearsalSwitching: true, rehearsalRoles: ['Tester'] }, false, unreadable, refused(RehearsalRefusal.NotPermitted)],
    ['a list entry holding a comma, which is one role', { allowRehearsalSwitching: true, rehearsalRoles: ['Developer,Tester'] }, false, tester, refused(RehearsalRefusal.NotPermitted)],
    ['a caller whose roles are not all strings', { allowRehearsalSwitching: true, rehearsalRoles: 'Tester' }, false, mixed, refused(RehearsalRefusal.NotPermitted)],
    ['roles whose list iterator hides them', { allowRehearsalSwitching: true, rehearsalRoles: hiding(['Developer'], []) }, false, tester, refused(RehearsalRefusal.NotPermitted)],
    ['a caller whose role list iterator hides a role that is not a string', { allowRehearsalSwitching: true, rehearsalRoles: 'Tester' }, false, hidden, refused(RehearsalRefusal.NotPermitted)],
    ['roles only of blanks', { allowRehearsalSwitching: true, rehearsalRoles: ' , ' }, false, tester, accepted('narrow')],
    ['roles set to null', { allowRehearsalSwitching: true, rehearsalRoles: null as unknown as string }, false, tester, accepted('narrow')],
    ['a gate refusing a caller that holds the role', { allowRehearsalSwitching: true, rehearsalRoles: 'Reader' }, false, reader, refused(RehearsalRefusal.NotAvailable)],
    ['the lock closed for a caller that holds the role', { rehearsalRoles: 'Tester' }, false, tester, refused(RehearsalRefusal.SwitchingNotAllowed)],
    ['the lock closed for a caller holding none of the roles', { rehearsalRoles: 'Developer' }, false, tester, refused(RehearsalRefusal.SwitchingNotAllowed)],
    ['a gate refusing a caller holding none of the roles', { allowRehearsalSwitching: true, rehearsalRoles: 'Developer' }, false, reader, refused(RehearsalRefusal.NotAvailable)],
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

describe('when resolving a proven rehearsal for a caller holding none of the rehearsal roles', () => {
    let proven: RehearsalResolution;
    beforeEach(async () => {
        proven = await a_staging_rehearsal({ rehearsalRoles: 'Developer' }, false, true).resolve(staging, tester, { rehearsal: 'Staging', overrides: undefined, permission: 'narrow' });
    });
    it('should trust the proof, which AuthProxy confirmed with the application', () => [proven.accepted, proven.accepted ? proven.rehearsal?.name : undefined].should.deep.equal([true, 'Staging']));
});

describe('when resolving for an on-behalf session with rehearsal roles', () => {
    let asked: RehearsalResolution;
    let proven: RehearsalResolution;
    beforeEach(async () => {
        const switching = a_staging_rehearsal({ allowRehearsalSwitching: true, rehearsalRoles: 'Tester' });
        asked = await switching.resolve(staging, onBehalf);
        proven = await switching.resolve(headers({}), onBehalf, { rehearsal: 'Staging', overrides: undefined, permission: 'none' });
    });
    it('should still refuse a rehearsal the session asks for', () => asked.should.deep.equal({ accepted: false, refusal: RehearsalRefusal.NotProven }));
    it('should run in the rehearsal the proof pins', () => [proven.accepted, proven.accepted ? proven.rehearsal?.name : undefined].should.deep.equal([true, 'Staging']));
});

describe('when describing what a caller can switch with rehearsal roles', () => {
    let holding: SwitchingStatus;
    let lacking: SwitchingStatus;
    beforeEach(async () => {
        holding = await a_staging_rehearsal({ allowRehearsalSwitching: true, rehearsalRoles: 'Tester' }).describe(tester);
        lacking = await a_staging_rehearsal({ allowRehearsalSwitching: true, rehearsalRoles: 'Developer' }).describe(tester);
    });
    it('should offer the rehearsal to a caller holding a role', () => holding.rehearsal.should.equal('selectable'));
    it('should not offer it to a caller holding none', () => lacking.rehearsal.should.equal('not-allowed'));
});
