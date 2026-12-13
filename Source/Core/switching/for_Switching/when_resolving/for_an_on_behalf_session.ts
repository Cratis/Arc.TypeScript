// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { RehearsalRefusal } from '../../../rehearsals/RehearsalRefusal.js';
import type { RehearsalResolution } from '../../../rehearsals/RehearsalResolution.js';
import { switchingCaller } from '../../SwitchingCaller.js';
import { a_staging_rehearsal, headers } from '../given/a_staging_rehearsal.js';

// tess may select Staging herself; a support person acting on her behalf may not choose one for her.
const onBehalf = switchingCaller({ id: 'tess', roles: ['Tester'], isAuthenticated: true,
    actor: { id: 'support', roles: ['support'], isAuthenticated: true } });

describe('when resolving for an on-behalf session', () => {
    let asked: RehearsalResolution;
    let development: RehearsalResolution;
    let proven: RehearsalResolution;
    let unasked: RehearsalResolution;
    beforeEach(async () => {
        const switching = a_staging_rehearsal({ allowRehearsalSwitching: true });
        asked = await switching.resolve(headers({ 'x-cratis-rehearsal': 'Staging' }), onBehalf);
        development = await a_staging_rehearsal({}, true).resolve(headers({ 'x-cratis-rehearsal': 'Staging' }), onBehalf);
        proven = await switching.resolve(headers({}), onBehalf, { rehearsal: 'Staging', overrides: undefined, permission: 'none' });
        unasked = await switching.resolve(headers({}), onBehalf);
    });
    it('should refuse a rehearsal the session asks for', () => asked.should.deep.equal({ accepted: false, refusal: RehearsalRefusal.NotProven }));
    it('should refuse it on a Development host too', () => development.should.deep.equal({ accepted: false, refusal: RehearsalRefusal.NotProven }));
    it('should run in the rehearsal the proof pins', () => [proven.accepted, proven.accepted ? proven.rehearsal?.name : undefined].should.deep.equal([true, 'Staging']));
    it('should run in production without a proof', () => [unasked.accepted, unasked.accepted ? unasked.rehearsal : 'refused'].should.deep.equal([true, undefined]));
});
