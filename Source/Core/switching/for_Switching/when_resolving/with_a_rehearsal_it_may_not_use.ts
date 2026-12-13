// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { beforeEach, describe, it, should } from 'vitest';
import { RehearsalRefusal } from '../../../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import type { SwitchingOptions } from '../../SwitchingOptions.js';
import type { SwitchingCaller } from '../../SwitchingCaller.js';
import { anonymous, a_staging_rehearsal, headers, reader, tester } from '../given/a_staging_rehearsal.js';

should();
const allowed: SwitchingOptions = { allowRehearsalSwitching: true };
const cases: readonly [string, SwitchingOptions, boolean, boolean, string, SwitchingCaller, RehearsalRefusal][] = [
    ['an invalid name', allowed, false, false, '1st', tester, RehearsalRefusal.Malformed],
    ['the header sent twice', allowed, false, false, 'Staging, Staging', tester, RehearsalRefusal.Malformed],
    ['a reserved name', allowed, true, false, 'Production', tester, RehearsalRefusal.Malformed],
    ['an undeclared rehearsal', allowed, false, false, 'Preview', tester, RehearsalRefusal.Undeclared],
    ['an undeclared rehearsal on a Development host', {}, true, false, 'Preview', tester, RehearsalRefusal.Undeclared],
    ['rehearsal switching closed by the application', {}, false, false, 'Staging', tester, RehearsalRefusal.SwitchingNotAllowed],
    ['a rehearsal that is not available to the caller', allowed, false, false, 'Staging', reader, RehearsalRefusal.NotAvailable],
    ['an anonymous caller', allowed, false, false, 'Staging', anonymous, RehearsalRefusal.NotPermitted],
    ['a rehearsal behind a forwarded identity verifier without a proof', allowed, false, true, 'Staging', tester, RehearsalRefusal.NotProven]
];

for (const [name, options, development, forwardedIdentity, rehearsal, caller, refusal] of cases) {
    describe(`when resolving ${name}`, () => {
        let resolution: RehearsalResolution;
        beforeEach(async () => {
            resolution = await a_staging_rehearsal(options, development, forwardedIdentity).resolve(headers({ 'x-cratis-rehearsal': rehearsal }), caller);
        });
        it(`should refuse it as ${refusal}`, () => resolution.should.deep.equal({ accepted: false, refusal }));
    });
}
