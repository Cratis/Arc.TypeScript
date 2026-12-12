// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import type { Principal } from '../../../identity/Principal.js';
import { RehearsalRefusal } from '../../../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import type { SwitchingOptions } from '../../SwitchingOptions.js';
import { a_staging_rehearsal, headers, reader, tester } from '../given/a_staging_rehearsal.js';

should();
const allowed: SwitchingOptions = { allowRehearsalSwitching: true, rehearsalRoles: 'Tester' };
const cases: readonly [string, SwitchingOptions, boolean, string, Principal | undefined, RehearsalRefusal][] = [
    ['an invalid name', allowed, false, '1st', tester, RehearsalRefusal.Malformed],
    ['the header sent twice', allowed, false, 'Staging, Staging', tester, RehearsalRefusal.Malformed],
    ['a reserved name', allowed, true, 'Production', tester, RehearsalRefusal.Malformed],
    ['an undeclared rehearsal', allowed, false, 'Preview', tester, RehearsalRefusal.Undeclared],
    ['an undeclared rehearsal on a Development host', {}, true, 'Preview', tester, RehearsalRefusal.Undeclared],
    ['rehearsal switching closed by the application', { rehearsalRoles: 'Tester' }, false, 'Staging', tester, RehearsalRefusal.SwitchingNotAllowed],
    ['a caller outside the rehearsal roles', allowed, false, 'Staging', reader, RehearsalRefusal.NotPermitted],
    ['an anonymous caller', { allowRehearsalSwitching: true }, false, 'Staging', undefined, RehearsalRefusal.NotPermitted]
];

for (const [name, options, development, rehearsal, principal, refusal] of cases) {
    describe(`when resolving ${name}`, () => {
        let resolution: RehearsalResolution;
        beforeEach(async () => {
            resolution = await a_staging_rehearsal(options, development).resolve(headers({ 'x-cratis-rehearsal': rehearsal }), principal);
        });
        it(`should refuse it as ${refusal}`, () => resolution.should.deep.equal({ accepted: false, refusal }));
    });
}
